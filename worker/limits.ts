import { ApiError, rateLimited, UNAVAILABLE_WAIT, upstreamUnavailable, type RateLimitScope } from "./errors";

/**
 * Abuse limits for the API routes.
 *
 * The rate limiting bindings (`RL_ANON` and `RL_USER` in cloudflare.config.ts) count requests in 60-second windows.
 * A binding does not tell when its window resets. Thus, a client that a binding stops waits OWN_LIMIT_WAIT seconds.
 * The limits for the calls to Hevy and Last.fm are in the upstream gate (see worker/upstream-gate.ts).
 */
const OWN_LIMIT_WAIT = 15;

/** Counts one request against a limiter. Throws `rate_limited` if the limit is reached. */
export async function take(limiter: RateLimit, key: string, scope: RateLimitScope): Promise<void> {
  const { success } = await limiter.limit({ key });
  if (!success) throw rateLimited(scope, OWN_LIMIT_WAIT);
}

/** The client IP address. Use it only as the rate limit key for routes without a verified identity. */
export function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") ?? "local";
}

/**
 * Gives an error that the client can retry a wait time (`retryAfter`):
 * - `rate_limited`: no change.
 * - `upstream_unavailable` (a temporary upstream error): the wait time is UNAVAILABLE_WAIT seconds.
 * Returns null for other errors.
 */
export function asRetryable(err: unknown): ApiError | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === "rate_limited") return err;
  if (err.code === "upstream_unavailable") {
    if (err.retryAfter !== undefined) return err;
    return upstreamUnavailable(err.scope === "hevy" ? "hevy" : "lastfm", UNAVAILABLE_WAIT);
  }
  return null;
}
