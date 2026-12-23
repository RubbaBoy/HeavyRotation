import { ApiError, isTransientFetchError, transientKind, upstreamUnavailable } from "./errors";
import { logEvent } from "./telemetry";
import { MIN_TAG_WEIGHT } from "./genres/resolve";
import type { LastfmUserResponse } from "./types";

/**
 * Client for the Last.fm API. It uses only read methods and the API key. It does not use user authentication.
 * Docs: https://www.last.fm/api
 */
export const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";
const USER_AGENT = "heavy-rotation/0.1";
/** The time limit for each call to Last.fm. */
const TIMEOUT_MS = 10_000;
/** The maximum page size of `user.getRecentTracks`. */
export const RECENT_TRACKS_PAGE_SIZE = 200;

/** The raw payload of `user.getInfo`. Last.fm returns most numbers as strings. */
interface LastfmUserInfoRaw {
  user: {
    name: string;
    realname: string;
    url: string;
    playcount: string;
    registered: { unixtime: string };
    image: { size: string; "#text": string }[];
  };
}

/**
 * Calls a Last.fm method. Converts Last.fm error codes to `ApiError`.
 * Do not log the request URL, because it contains the API key.
 */
export async function lastfmCall<T>(
  apiKey: string | undefined,
  method: string,
  params: Record<string, string>,
): Promise<T> {
  if (!apiKey) {
    throw new ApiError("server_misconfigured", 500, "LASTFM_API_KEY is not configured on the server.");
  }
  const url = new URL(LASTFM_BASE);
  url.search = new URLSearchParams({ ...params, method, api_key: apiKey, format: "json" }).toString();

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (isTransientFetchError(err)) {
      logEvent("upstream_error", { api: "lastfm", kind: transientKind(err) }, "warn");
      throw upstreamUnavailable("lastfm");
    }
    throw err;
  }
  const body = (await res.json().catch(() => null)) as ({ error?: number; message?: string } & T) | null;

  if (body && typeof body.error === "number") {
    // Errors 6 and 17 are answers about the Last.fm user, not errors of Last.fm.
    if (body.error !== 6 && body.error !== 17) {
      logEvent("upstream_error", { api: "lastfm", kind: "api_error", status: res.status, lastfmError: body.error }, "warn");
    }
    switch (body.error) {
      case 6: // Invalid parameters, or the user does not exist
        throw new ApiError("user_not_found", 404, "No Last.fm user with that name.");
      case 17: // The user hides their recent listening
        throw new ApiError("lastfm_private", 403, "This Last.fm profile hides its recent listening.");
      case 10: // Invalid API key
      case 26: // Suspended API key
        throw new ApiError("server_misconfigured", 500, "The server's Last.fm API key was rejected.");
      case 8: // Operation failed: a temporary error in the Last.fm backend
      case 11: // Service offline
      case 16: // Temporary error
        throw upstreamUnavailable("lastfm");
      case 29: // Rate limit. The gate sets the wait time (see worker/upstream-gate.ts).
        throw new ApiError("rate_limited", 429, "Last.fm is rate limiting requests.", { scope: "lastfm" });
      default:
        throw new ApiError("upstream_error", 502, `Last.fm error ${body.error}.`);
    }
  }
  if (!res.ok || !body) logEvent("upstream_error", { api: "lastfm", kind: "http", status: res.status }, "warn");
  if (res.status >= 500) throw upstreamUnavailable("lastfm");
  if (!res.ok || !body) {
    throw new ApiError("upstream_error", 502, `Last.fm API error (${res.status}).`);
  }
  return body;
}

export async function getLastfmUser(apiKey: string | undefined, username: string): Promise<LastfmUserResponse> {
  const { user } = await lastfmCall<LastfmUserInfoRaw>(apiKey, "user.getinfo", { user: username });
  const image = user.image.find((i) => i.size === "large")?.["#text"] || null;
  return {
    username: user.name,
    realname: user.realname || null,
    url: user.url,
    playcount: Number(user.playcount),
    registeredAt: Number(user.registered.unixtime),
    imageUrl: image,
  };
}

interface LastfmImage {
  size: string;
  "#text": string;
}

/** Last.fm sends this image when it has no album art. */
const PLACEHOLDER_IMAGE = "2a96cbd8b46e442fc41c2b86b821562f";
/** The hosts of the Last.fm images. */
export const LASTFM_IMAGE_HOSTS: ReadonlySet<string> = new Set(["lastfm-img.freetls.fastly.net", "lastfm.freetls.fastly.net"]);

/**
 * Returns the URL of the album art (300 pixels, or 174 pixels if Last.fm has no larger size).
 * Returns null for the placeholder image, and for a URL that is not HTTPS on a Last.fm image host.
 */
export function albumArtUrl(images: LastfmImage[] | undefined): string | null {
  const url = images?.find((i) => i.size === "extralarge")?.["#text"] || images?.find((i) => i.size === "large")?.["#text"];
  if (!url || url.includes(PLACEHOLDER_IMAGE)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && LASTFM_IMAGE_HOSTS.has(parsed.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** One entry of `user.getRecentTracks`. A "now playing" entry has `@attr.nowplaying` and no `date`. */
interface RecentTrackRaw {
  name: string;
  artist: { "#text": string };
  album?: { "#text": string };
  /** The album art in 4 sizes: small, medium, large, and extralarge. */
  image?: LastfmImage[];
  date?: { uts: string };
  "@attr"?: { nowplaying?: string };
}

/** The raw payload of `user.getRecentTracks`. With one track, Last.fm can return an object in place of an array. */
export interface RecentTracksRaw {
  recenttracks: {
    track?: RecentTrackRaw | RecentTrackRaw[];
    "@attr": { page: string; totalPages: string; total: string };
  };
}

export interface Scrobble {
  /** Unix seconds. */
  playedAt: number;
  artist: string;
  track: string;
  album: string | null;
  /** The URL of the album art, or null. */
  imageUrl: string | null;
}

export interface RecentTracksPage {
  scrobbles: Scrobble[];
  /** The number of scrobbles in the time range. */
  total: number;
  totalPages: number;
}

/** Converts a raw `user.getRecentTracks` payload. Removes "now playing" entries and entries without a time. */
export function parseRecentTracks(raw: RecentTracksRaw): RecentTracksPage {
  const list = raw.recenttracks.track;
  const tracks = Array.isArray(list) ? list : list ? [list] : [];
  const scrobbles: Scrobble[] = [];
  for (const t of tracks) {
    if (t["@attr"]?.nowplaying === "true" || !t.date?.uts) continue;
    const playedAt = Number(t.date.uts);
    if (!Number.isFinite(playedAt)) continue;
    scrobbles.push({
      playedAt,
      artist: t.artist?.["#text"] ?? "",
      track: t.name ?? "",
      album: t.album?.["#text"] || null,
      imageUrl: albumArtUrl(t.image),
    });
  }
  const attr = raw.recenttracks["@attr"];
  return { scrobbles, total: Number(attr?.total) || 0, totalPages: Number(attr?.totalPages) || 0 };
}

/**
 * Gets one page of the scrobbles of a user in a time range (Unix seconds, both ends included).
 * Last.fm sorts the scrobbles from newest to oldest.
 */
export async function getRecentTracks(
  apiKey: string | undefined,
  user: string,
  from: number,
  to: number,
  page = 1,
  limit = RECENT_TRACKS_PAGE_SIZE,
): Promise<RecentTracksPage> {
  const raw = await lastfmCall<RecentTracksRaw>(apiKey, "user.getrecenttracks", {
    user,
    from: String(from),
    to: String(to),
    page: String(page),
    limit: String(limit),
  });
  return parseRecentTracks(raw);
}

/** The raw payload of `artist.getTopTags`. With one tag, Last.fm can return an object in place of an array. */
export interface TopTagsRaw {
  toptags?: { tag?: TopTagRaw | TopTagRaw[] };
}

interface TopTagRaw {
  name: string;
  /** The weight of the tag. The top tag has 100. */
  count: number | string;
}

/** Converts a raw `artist.getTopTags` payload to the lowercase names of the tags with a weight of MIN_TAG_WEIGHT or more. */
export function parseTopTags(raw: TopTagsRaw): string[] {
  const list = raw.toptags?.tag;
  const tags = Array.isArray(list) ? list : list ? [list] : [];
  return tags
    .filter((t) => typeof t.name === "string" && t.name.trim() && Number(t.count) >= MIN_TAG_WEIGHT)
    .map((t) => t.name.trim().toLowerCase());
}

/**
 * Gets the top tags of an artist. Last.fm sorts the tags from the highest weight to the lowest.
 * Returns an empty list if Last.fm does not know the artist (error 6).
 */
export async function getArtistTopTags(apiKey: string | undefined, artist: string): Promise<string[]> {
  try {
    const raw = await lastfmCall<TopTagsRaw>(apiKey, "artist.gettoptags", { artist, autocorrect: "1" });
    return parseTopTags(raw);
  } catch (err) {
    if (err instanceof ApiError && err.code === "user_not_found") return [];
    throw err;
  }
}
