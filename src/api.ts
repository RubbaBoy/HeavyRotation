import type { ApiErrorBody, HevyMeResponse, LastfmUserResponse } from "../worker/types";

export type { ApiErrorBody, HevyMeResponse, LastfmUserResponse };

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!res.ok || body === null) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiRequestError(res.status, err?.code ?? "network_error", err?.message ?? `Request failed (${res.status}).`);
  }
  return body as T;
}

/* ---------- Hevy ---------- */

/** The URL that starts Hevy OAuth. Open it as a full page. Hevy sends the user back to `/` or to `/?hevy_error=…`. */
export const HEVY_LOGIN_URL = "/api/hevy/login";

/** The message for each `hevy_error` value from the OAuth callback redirect. */
export const HEVY_CALLBACK_ERRORS: Record<string, string> = {
  access_denied: "You declined the Hevy connection.",
  state_mismatch: "That sign-in link expired or was already used. Try again.",
  oauth_error: "Hevy sign-in failed. Try again.",
};

/**
 * Gets the connected Hevy user. Uses the OAuth session cookie, or a personal API key if you give one.
 * The personal API key is the fallback for Hevy Pro users. With no credential, the function throws `not_connected`.
 */
export function getHevyMe(apiKey?: string): Promise<HevyMeResponse> {
  return request("/api/hevy/me", apiKey ? { headers: { "X-Hevy-Api-Key": apiKey } } : undefined);
}

/** Clears the OAuth session cookie. */
export function logoutHevy(): Promise<void> {
  return request("/api/hevy/logout", { method: "POST" });
}

/* ---------- Last.fm ---------- */

/** Looks up a public Last.fm profile by username. */
export function getLastfmUser(username: string): Promise<LastfmUserResponse> {
  return request(`/api/lastfm/user/${encodeURIComponent(username)}`);
}
