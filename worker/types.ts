/**
 * API response types. The Worker and the frontend (src/api.ts) use these types.
 * The browser build also uses this file. Do not import Worker runtime modules here.
 */

/** The response of `GET /api/hevy/me`. */
export interface HevyMeResponse {
  username: string;
  profilePic: string | null;
  /** How this browser connects to Hevy: an OAuth session cookie ("oauth") or a personal API key ("api_key"). */
  authMethod: "oauth" | "api_key";
}

/** The response of `GET /api/lastfm/user/:username`. */
export interface LastfmUserResponse {
  username: string;
  realname: string | null;
  url: string;
  playcount: number;
  /** The registration time, in Unix seconds. */
  registeredAt: number;
  imageUrl: string | null;
}

/** The body of each API response that does not have a 2xx status. */
export interface ApiErrorBody {
  error: { code: string; message: string };
}
