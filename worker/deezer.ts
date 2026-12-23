import { ApiError, isTransientFetchError, transientKind, upstreamUnavailable } from "./errors";
import { logEvent } from "./telemetry";

/**
 * Client for the public Deezer API. The Worker uses it only to find album art for scrobbles that have no Last.fm album art.
 * The API needs no key. Docs: https://developers.deezer.com/api
 */
const DEEZER_BASE = "https://api.deezer.com/";
const USER_AGENT = "heavy-rotation/0.1";
/** The time limit for each call to Deezer. */
const TIMEOUT_MS = 10_000;
/** The number of search results that the Worker compares with the album. */
const SEARCH_LIMIT = 10;
/** The host of the Deezer images. */
export const DEEZER_IMAGE_HOSTS: ReadonlySet<string> = new Set(["cdn-images.dzcdn.net"]);

interface DeezerAlbum {
  title?: string;
  cover_xl?: string;
  cover_big?: string;
  artist?: { name?: string };
}

/** Words in brackets that are not part of the album name, for example "(Deluxe Edition)" or "[Remastered 2011]". */
const EDITION_SUFFIX = /\s*[([][^)\]]*\b(deluxe|edition|remaster(ed)?|expanded|anniversary|bonus|version|single|ep)\b[^)\]]*[)\]]\s*$/i;
/** A " - Single" or " - EP" suffix. */
const RELEASE_SUFFIX = /\s+-\s+(single|ep)$/i;

/**
 * Makes a name comparable: removes edition suffixes, accents, and punctuation, changes "&" to "and", and uses lowercase.
 * For example, "Love, Colette" and "Love Colette" give the same value.
 */
export function normalizeName(name: string): string {
  let n = name.trim();
  for (let prev = ""; prev !== n; ) {
    prev = n;
    n = n.replace(EDITION_SUFFIX, "").replace(RELEASE_SUFFIX, "");
  }
  return n
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Returns the URL if it is HTTPS on a Deezer image host. Otherwise returns null. */
export function deezerImageUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && DEEZER_IMAGE_HOSTS.has(parsed.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** Returns the cover URL of the first album with the same normalized artist and title, or null. */
export function pickAlbumArt(albums: readonly DeezerAlbum[], artist: string, album: string): string | null {
  const wantArtist = normalizeName(artist);
  const wantAlbum = normalizeName(album);
  if (!wantArtist || !wantAlbum) return null;
  for (const a of albums) {
    if (normalizeName(a.artist?.name ?? "") !== wantArtist || normalizeName(a.title ?? "") !== wantAlbum) continue;
    const url = deezerImageUrl(a.cover_xl) ?? deezerImageUrl(a.cover_big);
    if (url) return url;
  }
  return null;
}

interface DeezerTrack {
  title?: string;
  title_short?: string;
  artist?: { name?: string };
  album?: { cover_xl?: string; cover_big?: string };
}

/** Returns the album cover URL of the first track with the same normalized artist and title, or null. The short title has no version, for example "(Remix)". */
export function pickTrackArt(tracks: readonly DeezerTrack[], artist: string, track: string): string | null {
  const wantArtist = normalizeName(artist);
  const wantTrack = normalizeName(track);
  if (!wantArtist || !wantTrack) return null;
  for (const t of tracks) {
    if (normalizeName(t.artist?.name ?? "") !== wantArtist) continue;
    if (normalizeName(t.title ?? "") !== wantTrack && normalizeName(t.title_short ?? "") !== wantTrack) continue;
    const url = deezerImageUrl(t.album?.cover_xl) ?? deezerImageUrl(t.album?.cover_big);
    if (url) return url;
  }
  return null;
}

/**
 * Calls a Deezer search method, and returns the `data` list.
 * Converts the Deezer errors to `ApiError`. A Deezer rate limit is `rate_limited` with the scope "deezer".
 */
async function deezerSearch<T>(path: string, q: string): Promise<T[]> {
  const url = new URL(path, DEEZER_BASE);
  url.search = new URLSearchParams({ q, limit: String(SEARCH_LIMIT) }).toString();

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (isTransientFetchError(err)) {
      logEvent("upstream_error", { api: "deezer", kind: transientKind(err) }, "warn");
      throw upstreamUnavailable("deezer");
    }
    throw err;
  }
  const body = (await res.json().catch(() => null)) as {
    data?: T[];
    error?: { code?: number; message?: string };
  } | null;

  if (body?.error) {
    logEvent("upstream_error", { api: "deezer", kind: "api_error", status: res.status, deezerError: body.error.code }, "warn");
    // Code 4: "Quota limit exceeded". The gate sets the wait time (see worker/upstream-gate.ts).
    if (body.error.code === 4) throw new ApiError("rate_limited", 429, "Deezer is rate limiting requests.", { scope: "deezer" });
    throw new ApiError("upstream_error", 502, `Deezer error ${body.error.code ?? "unknown"}.`);
  }
  if (!res.ok || !body) logEvent("upstream_error", { api: "deezer", kind: "http", status: res.status }, "warn");
  if (res.status === 429) throw new ApiError("rate_limited", 429, "Deezer is rate limiting requests.", { scope: "deezer" });
  if (res.status >= 500) throw upstreamUnavailable("deezer");
  if (!res.ok || !body) throw new ApiError("upstream_error", 502, `Deezer API error (${res.status}).`);
  return body.data ?? [];
}

/** Searches Deezer for an album, and returns the URL of its cover (1000×1000), or null. */
export async function searchAlbumArt(artist: string, album: string): Promise<string | null> {
  return pickAlbumArt(await deezerSearch<DeezerAlbum>("search/album", `${artist} ${album}`), artist, album);
}

/** Searches Deezer for a track, and returns the URL of the cover of its album (1000×1000), or null. */
export async function searchTrackArt(artist: string, track: string): Promise<string | null> {
  return pickTrackArt(await deezerSearch<DeezerTrack>("search/track", `${artist} ${track}`), artist, track);
}
