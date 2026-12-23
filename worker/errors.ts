import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiErrorCode, RateLimitScope } from "./types";

export type { ApiErrorCode, RateLimitScope };

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: ContentfulStatusCode;
  /** For `rate_limited` and `upstream_unavailable`: the number of seconds that the client must wait before it sends the request again. */
  readonly retryAfter?: number;
  /** For `rate_limited`: the limit that stopped the request. For `upstream_unavailable`: the API that failed. */
  readonly scope?: RateLimitScope;

  constructor(
    code: ApiErrorCode,
    status: ContentfulStatusCode,
    message: string,
    extra?: { retryAfter?: number; scope?: RateLimitScope },
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = extra?.retryAfter;
    this.scope = extra?.scope;
  }
}

const SCOPE_MESSAGES: Record<RateLimitScope, string> = {
  hevy: "Hevy is busy. The request continues automatically.",
  lastfm: "Last.fm is busy. The request continues automatically.",
  deezer: "Deezer is busy. The request continues automatically.",
  user: "Too many requests from your account. The request continues automatically.",
  anon: "Too many requests from your network. Try again shortly.",
};

/** Makes a `rate_limited` error with a whole number of seconds to wait. */
export function rateLimited(scope: RateLimitScope, retryAfter: number): ApiError {
  return new ApiError("rate_limited", 429, SCOPE_MESSAGES[scope], {
    retryAfter: Math.max(1, Math.ceil(retryAfter)),
    scope,
  });
}

/** The number of seconds that a client waits after a temporary upstream error. */
export const UNAVAILABLE_WAIT = 10;

/**
 * Makes an `upstream_unavailable` error for a temporary failure of Hevy, Last.fm, or Deezer (a 5xx status, a timeout, or a network error).
 * Without `retryAfter`, the error is for the Worker: the Worker can try the call again. With `retryAfter`, the error is for the client.
 */
export function upstreamUnavailable(scope: "hevy" | "lastfm" | "deezer", retryAfter?: number): ApiError {
  const name = { hevy: "Hevy", lastfm: "Last.fm", deezer: "Deezer" }[scope];
  return new ApiError("upstream_unavailable", 503, `${name} had a temporary error. The request continues automatically.`, {
    retryAfter,
    scope,
  });
}

/** True for an error that a later attempt can fix: a 5xx status, a timeout, or a network error. */
export function isTransientFetchError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError"));
}

/** The `kind` of a transient fetch error in the `upstream_error` log event. */
export function transientKind(err: unknown): "timeout" | "network" {
  return err instanceof DOMException ? "timeout" : "network";
}

/** Returns the value of a Worker secret. Throws `server_misconfigured` if the value is missing. */
export function requireEnv<K extends keyof Env>(env: Env, name: K): NonNullable<Env[K]> {
  const value = env[name];
  if (!value) throw new ApiError("server_misconfigured", 500, `${String(name)} is not configured on the server.`);
  return value as NonNullable<Env[K]>;
}
