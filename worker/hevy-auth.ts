import { ApiError, requireEnv } from "./errors";
import { readCookie, removeCookie, writeCookie, type Ctx } from "./cookies";
import { publicUrl } from "./public-url";
import { refreshTokens, type HevyTokenResponse } from "./hevy";
import { take } from "./limits";
import { randomToken, seal, unseal } from "./session";
import { logEvent } from "./telemetry";

/**
 * The Hevy OAuth session.
 *
 * The session is in an encrypted, HttpOnly cookie in the browser of the user. It holds the access token and the refresh token.
 * Page JavaScript cannot read the tokens. The refresh token is only in the cookie.
 * - The access token is valid for 1 hour. The Worker refreshes it when it is less than 60 seconds from expiry.
 *   A sync run needs the access token for longer, so `POST /api/sync` asks for more time (see `minValidSeconds`).
 * - The session ends 30 days after sign-in. A refresh does not extend this time.
 */
const SESSION_COOKIE = "hevy_session";
const STATE_COOKIE = "hevy_oauth_state";
const STATE_TTL_SECONDS = 600; // Hevy authorization codes also expire after 10 minutes.
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_MARGIN_MS = 60_000;

export interface HevySession {
  accessToken: string;
  refreshToken: string;
  /** The expiry time of the access token, in Unix milliseconds. */
  expiresAt: number;
  /** The sign-in time, in Unix milliseconds. */
  issuedAt: number;
  userId: string;
  username: string;
  profilePic: string | null;
}

/** The OAuth redirect URI. It must be the same as a redirect URI of the Hevy OAuth app. */
export function redirectUri(c: Ctx): string {
  return `${publicUrl(c).origin}/api/hevy/callback`;
}

/** The content of the state cookie. */
interface SealedState {
  state: string;
  /** The expiry time, in Unix milliseconds. */
  exp: number;
}

/**
 * Makes the OAuth state and writes the state cookie. The cookie is encrypted with SESSION_SECRET.
 * Thus, a client cannot make a state cookie that the callback accepts.
 */
export async function issueState(c: Ctx): Promise<string> {
  const state = randomToken();
  const sealed: SealedState = { state, exp: Date.now() + STATE_TTL_SECONDS * 1000 };
  writeCookie(c, STATE_COOKIE, await seal(requireEnv(c.env, "SESSION_SECRET"), STATE_COOKIE, sealed), STATE_TTL_SECONDS);
  return state;
}

/** Checks the OAuth state. The state cookie is single-use, so this function always deletes it. */
export async function consumeState(c: Ctx, received: string | undefined): Promise<boolean> {
  const value = readCookie(c, STATE_COOKIE);
  removeCookie(c, STATE_COOKIE);
  if (!value || !received || !c.env.SESSION_SECRET) return false;
  const expected = await unseal<SealedState>(c.env.SESSION_SECRET, STATE_COOKIE, value);
  if (!expected || typeof expected.state !== "string" || !(expected.exp > Date.now())) return false;
  return expected.state.length === received.length && timingSafeEqual(expected.state, received);
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function writeSession(c: Ctx, session: HevySession): Promise<void> {
  const remainingSeconds = (session.issuedAt + SESSION_TTL_SECONDS * 1000 - Date.now()) / 1000;
  const value = await seal(requireEnv(c.env, "SESSION_SECRET"), SESSION_COOKIE, session);
  writeCookie(c, SESSION_COOKIE, value, remainingSeconds);
}

export async function startSession(c: Ctx, tokens: HevyTokenResponse): Promise<void> {
  const now = Date.now();
  await writeSession(c, {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: now + tokens.expires_in * 1000,
    issuedAt: now,
    userId: tokens.user_id,
    username: tokens.username,
    profilePic: tokens.profile_pic,
  });
}

/**
 * Reads the session cookie. If the access token expires in less than 60 seconds, or in less than `minValidSeconds`,
 * this function refreshes it and writes a new cookie.
 * Returns null and deletes the cookie if the session is not valid, is older than 30 days, or the refresh fails.
 * A refresh counts against the rate limit of the user. Thus, the function can throw `rate_limited`.
 */
export async function readSession(c: Ctx, options: { minValidSeconds?: number } = {}): Promise<HevySession | null> {
  const value = readCookie(c, SESSION_COOKIE);
  if (!value) return null;
  const session = await unseal<HevySession>(requireEnv(c.env, "SESSION_SECRET"), SESSION_COOKIE, value);
  const now = Date.now();
  if (!session || !session.refreshToken || session.issuedAt + SESSION_TTL_SECONDS * 1000 <= now) {
    endSession(c);
    return null;
  }
  const margin = Math.max(REFRESH_MARGIN_MS, (options.minValidSeconds ?? 0) * 1000);
  if (session.expiresAt - now > margin) return session;

  // The refresh calls Hevy. The limit stops a client that sends an old cookie again and again.
  await take(c.env.RL_USER, session.userId, "user");
  try {
    const tokens = await refreshTokens(
      requireEnv(c.env, "HEVY_CLIENT_ID"),
      requireEnv(c.env, "HEVY_CLIENT_SECRET"),
      session.refreshToken,
    );
    const refreshed: HevySession = {
      ...session,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      userId: tokens.user_id ?? session.userId,
      username: tokens.username ?? session.username,
      profilePic: tokens.profile_pic !== undefined ? tokens.profile_pic : session.profilePic,
    };
    await writeSession(c, refreshed);
    return refreshed;
  } catch (err) {
    if (err instanceof ApiError && err.code === "server_misconfigured") throw err;
    logEvent("hevy_refresh_failed", { code: err instanceof ApiError ? err.code : "network_error" }, "error");
    endSession(c);
    return null;
  }
}

export function endSession(c: Ctx): void {
  removeCookie(c, SESSION_COOKIE);
}
