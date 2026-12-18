import { ApiError } from "./errors";
import type { LastfmUserResponse } from "./types";

/**
 * Client for the Last.fm API. It uses only read methods and the API key. It does not use user authentication.
 * Docs: https://www.last.fm/api
 */
export const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";
const USER_AGENT = "heavy-rotation/0.1";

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

/** Calls a Last.fm method. Converts Last.fm error codes to `ApiError`. */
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

  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as ({ error?: number; message?: string } & T) | null;

  if (body && typeof body.error === "number") {
    switch (body.error) {
      case 6: // Invalid parameters, or the user does not exist
        throw new ApiError("user_not_found", 404, "No Last.fm user with that name.");
      case 10: // Invalid API key
      case 26: // Suspended API key
        throw new ApiError("server_misconfigured", 500, "The server's Last.fm API key was rejected.");
      case 29:
        throw new ApiError("rate_limited", 429, "Last.fm is rate limiting requests. Try again shortly.");
      default:
        throw new ApiError("upstream_error", 502, `Last.fm error ${body.error}: ${body.message ?? "unknown"}`);
    }
  }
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
