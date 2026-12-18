import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { requireEnv } from "./errors";
import type { HevyCredential, HevyTokenResponse } from "./hevy";
import { randomToken, seal, unseal } from "./session";

/**
 * The Hevy OAuth session.
 *
 * The Worker keeps only the access token. The token is valid for 1 hour and is in an encrypted, HttpOnly cookie.
 * The Worker discards the refresh token. The Worker computes a Wrapped in one session, so it does not need a long-lived credential.
 */
type Ctx = Context<{ Bindings: Env }>;

const SESSION_COOKIE = "hevy_session";
const STATE_COOKIE = "hevy_oauth_state";
const STATE_TTL_SECONDS = 600; // Hevy authorization codes also expire after 10 minutes.

export interface HevySession {
  accessToken: string;
  /** The expiry time, in Unix milliseconds. */
  expiresAt: number;
  userId: string;
  username: string;
  profilePic: string | null;
}

function cookieBase(c: Ctx) {
  return {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax" as const, // With "Lax", the browser sends the cookie on the top-level redirect from hevy.com.
    path: "/api/hevy",
  };
}

/** The OAuth redirect URI. It must be the same as a redirect URI of the Hevy OAuth app. */
export function redirectUri(c: Ctx): string {
  return `${new URL(c.req.url).origin}/api/hevy/callback`;
}

export function issueState(c: Ctx): string {
  const state = randomToken();
  setCookie(c, STATE_COOKIE, state, { ...cookieBase(c), maxAge: STATE_TTL_SECONDS });
  return state;
}

/** Checks the OAuth state. The state cookie is single-use, so this function always deletes it. */
export function consumeState(c: Ctx, received: string | undefined): boolean {
  const expected = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, cookieBase(c));
  return !!expected && !!received && expected.length === received.length && timingSafeEqual(expected, received);
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function startSession(c: Ctx, tokens: HevyTokenResponse): Promise<void> {
  const session: HevySession = {
    accessToken: tokens.access_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
    userId: tokens.user_id,
    username: tokens.username,
    profilePic: tokens.profile_pic,
  };
  const value = await seal(requireEnv(c.env, "SESSION_SECRET"), session);
  setCookie(c, SESSION_COOKIE, value, { ...cookieBase(c), maxAge: tokens.expires_in });
}

export async function readSession(c: Ctx): Promise<HevySession | null> {
  const value = getCookie(c, SESSION_COOKIE);
  if (!value) return null;
  const session = await unseal<HevySession>(requireEnv(c.env, "SESSION_SECRET"), value);
  if (!session || session.expiresAt <= Date.now()) {
    endSession(c);
    return null;
  }
  return session;
}

export function endSession(c: Ctx): void {
  deleteCookie(c, SESSION_COOKIE, cookieBase(c));
}

/**
 * Gets the Hevy credential of the caller.
 * A personal API key in the `X-Hevy-Api-Key` header has priority. If there is no key, the function uses the OAuth session cookie.
 */
export async function getCredential(c: Ctx): Promise<{ credential: HevyCredential; session: HevySession | null } | null> {
  const apiKey = c.req.header("x-hevy-api-key")?.trim();
  if (apiKey) return { credential: { type: "api_key", apiKey }, session: null };
  const session = await readSession(c);
  if (session) return { credential: { type: "oauth", accessToken: session.accessToken }, session };
  return null;
}
