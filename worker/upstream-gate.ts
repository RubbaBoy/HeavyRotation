import { DurableObject, exports } from "cloudflare:workers";
import { ApiError } from "./errors";
import { logEvent } from "./telemetry";
import type { RateLimitScope, RetryableCode } from "./types";

/**
 * The global rate limit for the calls to Hevy, Last.fm, and Deezer.
 *
 * All calls come from the Worker, so all users share the limits of each API:
 * - Hevy permits 1,000 requests in 5 minutes for each IP address.
 * - Last.fm permits 5 requests each second for each IP address, averaged over 5 minutes.
 * - Deezer permits 50 requests in 5 seconds for each IP address.
 *
 * There is one `UpstreamGate` Durable Object for each API. Each call to an API first reserves a slot in its gate.
 * The gate spaces the slots with a token bucket (GCRA), so the count is exact for all Cloudflare locations.
 * After an upstream rate limit (a Hevy 429, Last.fm error 29, or Deezer error 4), the gate gives no slots until a cooldown ends.
 */
export type UpstreamApi = "hevy" | "lastfm" | "deezer";

interface GateConfig {
  /** The time between two calls at the steady rate. */
  intervalMs: number;
  /** The number of calls that can go immediately after a quiet period. */
  burst: number;
  /** The first cooldown after an upstream rate limit, in seconds. */
  baseBackoff: number;
}

const CONFIG: Record<UpstreamApi, GateConfig> = {
  // 3 calls each second: 900 in 5 minutes.
  hevy: { intervalMs: 334, burst: 10, baseBackoff: 60 },
  // 4 calls each second.
  lastfm: { intervalMs: 250, burst: 8, baseBackoff: 30 },
  // 5 calls each second: half of the Deezer limit.
  deezer: { intervalMs: 200, burst: 10, baseBackoff: 30 },
};
/** The maximum cooldown. Hevy counts in windows of 5 minutes. */
const MAX_BACKOFF = 300;
/** A caller waits in its own code for a slot that is this near. For a later slot, the gate tells the caller to come back. */
export const MAX_INLINE_WAIT_MS = 10_000;

/**
 * The token bucket math (GCRA). `tat` is the theoretical arrival time of the next call, in milliseconds.
 * Returns the wait for a call that arrives at `now`, and the next `tat` if the call takes the slot.
 */
export function nextSlot(tat: number, now: number, intervalMs: number, burst: number): { waitMs: number; tat: number } {
  const next = Math.max(tat, now) + intervalMs;
  return { waitMs: Math.max(0, next - burst * intervalMs - now), tat: next };
}

/** The next cooldown after an upstream rate limit. A rate limit soon after the last cooldown makes the next cooldown two times longer. */
export function nextCooldown(
  prev: { until: number; backoff: number } | null,
  now: number,
  baseBackoff: number,
): { until: number; backoff: number } {
  const repeat = prev !== null && now < prev.until + prev.backoff * 1000;
  const backoff = repeat ? Math.min(prev.backoff * 2, MAX_BACKOFF) : baseBackoff;
  return { until: Math.max(now + backoff * 1000, prev?.until ?? 0), backoff };
}

export interface Reservation {
  /** True if the caller has a slot. It must wait `waitMs`, then make the call. */
  reserved: boolean;
  /** The wait in milliseconds. Without a slot: the time until the caller can ask again. */
  waitMs: number;
}

interface Cooldown {
  until: number;
  backoff: number;
}

export class UpstreamGate extends DurableObject<Env> {
  /** The theoretical arrival time of each API. The bucket is in memory: after an eviction, it starts full, which is safe. */
  private tat: Record<UpstreamApi, number> = { hevy: 0, lastfm: 0, deezer: 0 };
  private cooldown: Partial<Record<UpstreamApi, Cooldown>> = {};

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.cooldown = (await ctx.storage.get<Partial<Record<UpstreamApi, Cooldown>>>("cooldown")) ?? {};
    });
  }

  /** Reserves the next slot for a call. Gives no slot if a cooldown is active or the slot is more than `maxWaitMs` away. */
  reserve(api: UpstreamApi, maxWaitMs: number): Reservation {
    const now = Date.now();
    const cooldown = this.cooldown[api];
    if (cooldown && cooldown.until > now) return { reserved: false, waitMs: cooldown.until - now };
    const { intervalMs, burst } = CONFIG[api];
    const slot = nextSlot(this.tat[api], now, intervalMs, burst);
    if (slot.waitMs > maxWaitMs) return { reserved: false, waitMs: slot.waitMs };
    this.tat[api] = slot.tat;
    return { reserved: true, waitMs: slot.waitMs };
  }

  /** Starts or extends the cooldown after an upstream rate limit. Returns the wait in milliseconds. */
  async reportRateLimit(api: UpstreamApi): Promise<number> {
    const now = Date.now();
    const next = nextCooldown(this.cooldown[api] ?? null, now, CONFIG[api].baseBackoff);
    this.cooldown[api] = next;
    await this.ctx.storage.put("cooldown", this.cooldown);
    logEvent("upstream_cooldown", { api, cooldownS: Math.round((next.until - now) / 1000) }, "warn");
    return next.until - now;
  }
}

/** The result of a gated call. Without a value, the caller must wait `waitMs`, then try again. */
export type Gated<T> =
  | { ok: true; value: T }
  | { ok: false; waitMs: number; scope: Extract<RateLimitScope, UpstreamApi>; reason: RetryableCode };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** True if the error is a rate limit response from the API. */
function isUpstreamRateLimit(err: unknown, api: UpstreamApi): boolean {
  return err instanceof ApiError && err.code === "rate_limited" && err.scope === api;
}

/**
 * Makes one call to an API through its gate.
 * - A slot in the next MAX_INLINE_WAIT_MS: the function waits, then makes the call.
 * - A later slot, an active cooldown, or an upstream rate limit: the function returns the wait time, and does not throw.
 * Other errors of `call` go to the caller.
 */
export async function gated<T>(api: UpstreamApi, call: () => Promise<T>): Promise<Gated<T>> {
  const gate = exports.UpstreamGate.getByName(api);
  const slot = await gate.reserve(api, MAX_INLINE_WAIT_MS);
  if (!slot.reserved) return { ok: false, waitMs: slot.waitMs, scope: api, reason: "rate_limited" };
  if (slot.waitMs > 0) await sleep(slot.waitMs);
  try {
    return { ok: true, value: await call() };
  } catch (err) {
    if (!isUpstreamRateLimit(err, api)) throw err;
    return { ok: false, waitMs: await gate.reportRateLimit(api), scope: api, reason: "rate_limited" };
  }
}
