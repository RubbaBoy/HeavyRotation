import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from "cloudflare:workers";
import { ensureSchema, nowSeconds } from "./db";
import { ApiError } from "./errors";
import { getExerciseHistory, listWorkoutEvents, listWorkouts, type HevyCredential } from "./hevy";
import {
  decideFit,
  densityFromTotal,
  nextDensity,
  planRanges,
  YEAR_START,
  type FetchRange,
} from "./scrobble-plan";
import { unseal } from "./session";
import {
  artistsNeedingTags,
  countScrobbles,
  artNeedingLookup,
  dropOtherWindows,
  exercisesNeedingBests,
  fetchDeezerArt,
  fetchArtistTags,
  fetchContext,
  fetchPage,
  fetchRange,
  fetchWindow,
  finishWorkoutSync,
  GateWait,
  MAX_HEVY_PAGES,
  readProfile,
  recentWorkouts,
  saveExerciseBest,
  toIso,
  saveProfile,
  saveWorkoutEvents,
  toPlanWorkout,
  workoutsNeedingFetch,
  workoutSyncSince,
  type ArtKey,
} from "./sync";
import { finishRun, setRunStatus, type RunResult } from "./sync-runs";
import { logEvent, userKey, type EventFields } from "./telemetry";
import type { LastfmFit, RateLimitScope, RetryableCode, SyncScope } from "./types";
import { gated, type UpstreamApi } from "./upstream-gate";

/**
 * The sync of one user: all Hevy workouts since the start of the year, then the Last.fm scrobbles in each workout,
 * then the Last.fm top tags of each artist in the scrobbles.
 *
 * A run with the "recent" scope is for the workout images. It gets one Hevy page of workouts, not all workouts of the year.
 * It does not get the bests of the exercises, and it does not ask the fit question. The other steps are the same.
 *
 * `POST /api/sync` starts one instance for each run. The run continues if the user closes the page.
 * - Each step writes its data to D1 before it ends. A step that runs again writes the same data.
 * - Step outputs hold only numbers and IDs. Cloudflare keeps the outputs, and `GET /api/sync/events` reads them.
 * - When an upstream gate has no slot soon, the run sleeps (see `gatedStep`). A sleeping run does not use a place in the concurrency limit.
 * - The step names are part of the progress protocol. `reduceSyncEvent` (worker/sync-events.ts) reads them.
 * - The `finish` step writes one `sync_run` log event with the times and the counts of the run (see `RunStats`).
 *
 * The input holds the Hevy access token, encrypted with SESSION_SECRET and bound to the run ID.
 * The token is valid for 1 hour. The refresh token is not in the input.
 */
export interface SyncParams {
  hevyUserId: string;
  /** The Last.fm username, as Last.fm writes it. */
  lastfmName: string;
  /** The output of `seal(SESSION_SECRET, syncTokenPurpose(runId), SyncToken)`. */
  sealed: string;
  /** The default is "year". */
  scope?: SyncScope;
  /** For the "recent" scope: the Hevy page of workouts. Page 1 has the most recent workouts. The default is 1. */
  page?: number;
}

export interface SyncToken {
  accessToken: string;
  /** The expiry time of the access token, in Unix milliseconds. */
  expiresAt: number;
}

/** The encryption purpose of the token of a run. A token of one run does not decrypt in a different run. */
export const syncTokenPurpose = (runId: string) => `sync:${runId}`;

/** The number of recent workouts that the Last.fm check samples. */
const SAMPLE_SIZE = 3;
/** The Worker uses a saved Last.fm year total for this number of seconds. */
const PROFILE_TTL = 24 * 60 * 60;
/** The maximum number of workouts in one plan. */
const PLAN_LIMIT = 1000;
/** The number of ranges in one round. After each round, the run plans again with a better density. */
const ROUND_RANGES = 12;
const MAX_ROUNDS = 50;
/** The number of ranges that the run fetches at the same time. */
const LASTFM_CONCURRENCY = 3;
/** A safety limit for the Last.fm calls of one run. */
const MAX_LASTFM_CALLS = 2000;
/** The maximum number of artists that one plan of the genres phase counts. */
const GENRE_PLAN_LIMIT = 1000;
/** The number of artists in one round of the genres phase. */
const GENRE_ROUND_ARTISTS = 24;
/** The number of artists in one step of the genres phase. */
const GENRE_STEP_ARTISTS = 8;
/** The limit for the `artist.getTopTags` calls of one run. At the limit, the genres phase stops, and the next sync continues it. */
const MAX_TAG_CALLS = 1000;
/** The maximum number of Deezer searches that one plan of the art phase counts. */
const ART_PLAN_LIMIT = 1000;
/** The number of Deezer searches in one round of the art phase. */
const ART_ROUND_SEARCHES = 30;
/** The number of Deezer searches in one step of the art phase. */
const ART_STEP_SEARCHES = 10;
/** The limit for the Deezer calls of one run. At the limit, the art phase stops, and the next sync continues it. */
const MAX_ART_CALLS = 500;
/** The maximum number of waits for a gate in one step, before the run stops. */
const MAX_GATE_TRIES = 30;

/** The retries for a step that calls an upstream API. They handle temporary errors (for example Last.fm error 8). */
const UPSTREAM_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
  timeout: "5 minutes",
};

/** An error that stops the run with a code. */
class SyncError extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

/** The output of a gated step: a value, a wait for the gate, or an error that a retry cannot fix. */
type StepOut<T> =
  | { value: T }
  | { wait: { waitMs: number; scope: RateLimitScope; reason: RetryableCode } }
  | { fail: { code: string } };

/**
 * The times and the counts of one run, for the `sync_run` log event.
 *
 * Caution: the Workflow code outside a step runs again each time the run continues after a sleep.
 * Thus, each value must come from a step output. Do not set a value from `Date.now()` outside a step.
 */
interface RunStats {
  scope: SyncScope;
  /** True if the run asks Hevy for all workouts of the year. */
  firstSync?: boolean;
  /** The start of each phase, in Unix milliseconds. A phase that did not start has no time. */
  startAt?: number;
  checkAt?: number;
  musicAt?: number;
  extrasAt?: number;
  fitAskAt?: number;
  fitContinueAt?: number;
  /** The sum of the sleeps for each upstream gate, in milliseconds. Steps that run at the same time can sleep at the same time. */
  waitMs: Record<UpstreamApi, number>;
  gateWaits: number;
  hevyPages: number;
  /** The number of workouts without scrobbles in the first plan. */
  workoutsToFetch?: number;
  lastfmCalls: number;
  tagCalls: number;
  artCalls: number;
  genresStopped: boolean;
  artStopped: boolean;
}

/** Errors that a step retry can fix. Other errors stop the run. */
function isRetryable(err: unknown): boolean {
  return !(err instanceof ApiError) || err.code === "upstream_unavailable";
}

export class SyncWorkflow extends WorkflowEntrypoint<Env, SyncParams> {
  async run(event: Readonly<WorkflowEvent<SyncParams>>, step: WorkflowStep): Promise<RunResult> {
    const runId = event.instanceId;
    const db = this.env.DB;
    const stats: RunStats = {
      scope: event.payload.scope === "recent" ? "recent" : "year",
      waitMs: { hevy: 0, lastfm: 0, deezer: 0 },
      gateWaits: 0,
      hevyPages: 0,
      lastfmCalls: 0,
      tagCalls: 0,
      artCalls: 0,
      genresStopped: false,
      artStopped: false,
    };
    let result: RunResult;
    try {
      result = await this.sync(event.payload, runId, step, stats);
    } catch (err) {
      result = { status: "failed", errorCode: err instanceof SyncError ? err.code : "internal_error" };
    }
    await step.do("finish", async () => {
      await finishRun(db, runId, result);
      const fields = await this.summary(event.payload.hevyUserId, event.timestamp.getTime(), stats, result);
      logEvent("sync_run", fields, result.status === "failed" ? "error" : "log");
      return { finished: true };
    });
    return result;
  }

  /** The fields of the `sync_run` log event. Call it only in a step, because it reads the clock. */
  private async summary(hevyUserId: string, createdAt: number, stats: RunStats, result: RunResult): Promise<EventFields> {
    const end = Date.now();
    /** The time from `from` to the next phase that started, or to the end of the run. */
    const until = (from: number | undefined, ...next: (number | undefined)[]) =>
      from === undefined ? undefined : Math.max(0, (next.find((at) => at !== undefined) ?? end) - from);
    const fitWaitMs = until(stats.fitAskAt, stats.fitContinueAt) ?? 0;
    const checkMs = until(stats.checkAt, stats.musicAt, stats.extrasAt);
    return {
      user: await userKey(this.env.SESSION_SECRET, hevyUserId),
      scope: stats.scope,
      firstSync: stats.firstSync,
      status: result.status,
      errorCode: result.errorCode ?? undefined,
      fit: result.fit ?? undefined,
      hevyIncomplete: result.hevyIncomplete,
      genresStopped: stats.genresStopped,
      artStopped: stats.artStopped,
      totalMs: Math.max(0, end - createdAt),
      queueMs: stats.startAt === undefined ? undefined : Math.max(0, stats.startAt - createdAt),
      fitWaitMs,
      workoutsMs: until(stats.startAt, stats.checkAt),
      checkMs: checkMs === undefined ? undefined : Math.max(0, checkMs - fitWaitMs),
      musicMs: until(stats.musicAt, stats.extrasAt),
      extrasMs: until(stats.extrasAt),
      hevyWaitMs: stats.waitMs.hevy,
      lastfmWaitMs: stats.waitMs.lastfm,
      deezerWaitMs: stats.waitMs.deezer,
      gateWaits: stats.gateWaits,
      hevyPages: stats.hevyPages,
      workoutsToFetch: stats.workoutsToFetch,
      lastfmCalls: stats.lastfmCalls,
      tagCalls: stats.tagCalls,
      artCalls: stats.artCalls,
    };
  }

  /**
   * Runs `call` in a step. If the gate has no slot soon, the step ends with the wait time.
   * Then the run sleeps and runs the call again in a new step.
   */
  private async gatedStep<T>(step: WorkflowStep, stats: RunStats, name: string, call: () => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= MAX_GATE_TRIES; attempt++) {
      const out = await this.upstreamStep<T>(step, `${name} t${attempt}`, call);
      if ("value" in out) return out.value;
      if ("fail" in out) throw new SyncError(out.fail.code);
      const sleepMs = Math.max(1000, Math.ceil(out.wait.waitMs));
      const { scope } = out.wait;
      if (scope === "hevy" || scope === "lastfm" || scope === "deezer") stats.waitMs[scope] += sleepMs;
      stats.gateWaits++;
      await step.sleep(`wait ${scope} ${name} t${attempt}`, sleepMs);
    }
    throw new SyncError("rate_limited", `The gate had no slot after ${MAX_GATE_TRIES} waits.`);
  }

  /** Runs one attempt of a gated call in a step. A temporary error that stays after all retries stops the run. */
  private async upstreamStep<T>(step: WorkflowStep, name: string, call: () => Promise<T>): Promise<StepOut<T>> {
    try {
      return (await step.do(name, UPSTREAM_STEP, async () => {
        try {
          return { value: await call() } as never;
        } catch (err) {
          if (err instanceof GateWait) {
            const { waitMs, scope, reason } = err.wait;
            return { wait: { waitMs, scope, reason } } as never;
          }
          if (isRetryable(err)) throw err;
          return { fail: { code: (err as ApiError).code } } as never;
        }
      })) as StepOut<T>;
    } catch {
      throw new SyncError("upstream_unavailable");
    }
  }

  /** Decrypts the Hevy token of the run. Returns null if the token is not valid or expires in less than 10 seconds. */
  private async credential(sealed: string, runId: string): Promise<HevyCredential | null> {
    const token = await unseal<SyncToken>(this.env.SESSION_SECRET ?? "", syncTokenPurpose(runId), sealed);
    if (!token || token.expiresAt - Date.now() < 10_000) return null;
    return { accessToken: token.accessToken };
  }

  private async sync(params: SyncParams, runId: string, step: WorkflowStep, stats: RunStats): Promise<RunResult> {
    const db = this.env.DB;
    const { hevyUserId, lastfmName } = params;
    const lastfmUser = lastfmName.toLowerCase();

    const { since, startedAt, at } = await step.do("start", async () => {
      const at = Date.now();
      await ensureSchema(db);
      await setRunStatus(db, runId, "running");
      await dropOtherWindows(db, hevyUserId, lastfmUser);
      return { since: await workoutSyncSince(db, hevyUserId), startedAt: nowSeconds(), at };
    });
    stats.startAt = at;
    stats.firstSync = since === toIso(YEAR_START);

    const recent = params.scope === "recent";
    let hevyIncomplete = false;

    /* Hevy, "recent" scope: one page of workouts. The cursor of the year sync does not change. */
    if (recent) {
      const page = Math.max(1, Math.min(params.page ?? 1, MAX_HEVY_PAGES));
      const out = await this.gatedStep(step, stats, `hevy recent p${page}`, async () => {
        const credential = await this.credential(params.sealed, runId);
        if (!credential) return { expired: true as const };
        try {
          const res = await gated("hevy", () => listWorkouts(credential, page));
          if (!res.ok) throw new GateWait(res);
          const workouts = res.value.workouts ?? [];
          return { saved: await saveWorkoutEvents(db, hevyUserId, workouts.map((workout) => ({ type: "updated" as const, workout }))) };
        } catch (err) {
          if (err instanceof ApiError && err.code === "session_expired") return { expired: true as const };
          throw err;
        }
      });
      if ("expired" in out) hevyIncomplete = true;
      else stats.hevyPages++;
    }

    /* Hevy, "year" scope: one step for each page of workout events. */
    let pageCount = recent ? 0 : 1;
    for (let page = 1; page <= Math.min(pageCount, MAX_HEVY_PAGES); page++) {
      const out = await this.gatedStep(step, stats, `hevy p${page}`, async () => {
        const credential = await this.credential(params.sealed, runId);
        if (!credential) return { expired: true as const };
        try {
          const res = await gated("hevy", () => listWorkoutEvents(credential, since, page));
          if (!res.ok) throw new GateWait(res);
          const events = await saveWorkoutEvents(db, hevyUserId, res.value.events ?? []);
          return { page, pageCount: Math.min(res.value.page_count ?? 0, MAX_HEVY_PAGES), events };
        } catch (err) {
          if (err instanceof ApiError && err.code === "session_expired") return { expired: true as const };
          throw err;
        }
      });
      if ("expired" in out) {
        hevyIncomplete = true;
        break;
      }
      stats.hevyPages++;
      pageCount = out.pageCount;
      if (out.events === 0) break;
    }
    if (!recent && !hevyIncomplete) {
      await step.do("hevy done", async () => {
        await finishWorkoutSync(db, hevyUserId, startedAt);
        return { done: true };
      });

      /* Hevy: the bests before the year of the top exercises, one step for each exercise. */
      const { ids } = await step.do("hevy bests", async () => ({ ids: await exercisesNeedingBests(db, hevyUserId) }));
      for (const id of ids) {
        const out = await this.gatedStep(step, stats, `hevy best ${id}`, async () => {
          const credential = await this.credential(params.sealed, runId);
          if (!credential) return { expired: true as const };
          try {
            const res = await gated("hevy", () => getExerciseHistory(credential, id, toIso(YEAR_START)));
            if (!res.ok) throw new GateWait(res);
            await saveExerciseBest(db, hevyUserId, id, res.value);
            return { saved: true };
          } catch (err) {
            if (err instanceof ApiError && err.code === "session_expired") return { expired: true as const };
            // Hevy has no history for the exercise. The exercise has no bests before the year.
            if (err instanceof ApiError && err.code === "upstream_error") {
              await saveExerciseBest(db, hevyUserId, id, []);
              return { saved: true };
            }
            throw err;
          }
        });
        if ("expired" in out) {
          hevyIncomplete = true;
          break;
        }
      }
    }

    /* The Last.fm check. */
    const profile = await this.gatedStep(step, stats, "lastfm total", async () => {
      const at = Date.now();
      const saved = await readProfile(db, lastfmUser);
      const now = nowSeconds();
      if (saved && now - saved.checked_at <= PROFILE_TTL) return { yearTotal: saved.year_total, checkedAt: saved.checked_at, calls: 0, at };
      const ctx = fetchContext(this.env, lastfmName);
      const total = (await fetchPage(ctx, YEAR_START, now, 1, 1)).total;
      await saveProfile(db, lastfmUser, { year_total: total, checked_at: now });
      return { yearTotal: total, checkedAt: now, calls: ctx.calls, at };
    });
    stats.checkAt = profile.at;
    stats.lastfmCalls += profile.calls;
    if (profile.yearTotal <= 0) return { status: "done", fit: "no_scrobbles", hevyIncomplete };

    // The workout images need no fit check: the user sees the workouts that have no music.
    const sample = recent
      ? { fit: "ok" as LastfmFit, calls: 0 }
      : await this.gatedStep(step, stats, "sample", async () => {
          const ctx = fetchContext(this.env, lastfmName);
          const counts: number[] = [];
          for (const row of await recentWorkouts(db, hevyUserId, lastfmUser, SAMPLE_SIZE)) {
            const w = toPlanWorkout(row);
            counts.push(row.needs_fetch ? (await fetchWindow(ctx, w)).matched : await countScrobbles(db, lastfmUser, w));
          }
          const fit: LastfmFit = decideFit(profile.yearTotal, counts);
          return { fit, sampled: counts.length, calls: ctx.calls };
        });
    stats.lastfmCalls += sample.calls;

    if (sample.fit === "no_gym_music") {
      const asked = await step.do("ask fit", async () => {
        await setRunStatus(db, runId, "waiting_fit");
        return { asked: true, at: Date.now() };
      });
      stats.fitAskAt = asked.at;
      let proceed = false;
      try {
        const answer = await step.waitForEvent<{ continue: boolean }>("fit decision", { type: "fit", timeout: "1 hour" });
        proceed = answer.payload.continue === true;
      } catch {
        // No answer in 1 hour.
      }
      if (!proceed) return { status: "stopped", fit: sample.fit, hevyIncomplete };
      const continued = await step.do("fit continue", async () => {
        await setRunStatus(db, runId, "running");
        return { continued: true, at: Date.now() };
      });
      stats.fitContinueAt = continued.at;
    }

    /* Scrobbles: rounds of grouped ranges. Each round plans with the density from the ranges that are done. */
    const yearDensity = densityFromTotal(profile.yearTotal, profile.checkedAt);
    let seen = 0;
    let span = 0;
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      const density = nextDensity(yearDensity, seen, span);
      const plan = await step.do(`plan r${round}`, async () => {
        const at = Date.now();
        const rows = await workoutsNeedingFetch(db, hevyUserId, lastfmUser, PLAN_LIMIT);
        const ranges: FetchRange[] = planRanges(rows.map(toPlanWorkout), density).slice(0, ROUND_RANGES);
        return { remaining: rows.length, ranges, at };
      });
      if (round === 1) {
        stats.musicAt = plan.at;
        stats.workoutsToFetch = plan.remaining;
      }
      if (plan.remaining === 0) break;

      for (let g = 0; g < plan.ranges.length; g += LASTFM_CONCURRENCY) {
        const group = plan.ranges.slice(g, g + LASTFM_CONCURRENCY);
        const results = await Promise.all(
          group.map((range, j) =>
            this.gatedStep(step, stats, `range r${round}.${g + j}`, async () => {
              const ctx = fetchContext(this.env, lastfmName);
              const res = await fetchRange(ctx, range);
              return { ...res, calls: ctx.calls };
            }),
          ),
        );
        for (const res of results) {
          seen += res.seen;
          span += res.span;
          stats.lastfmCalls += res.calls;
        }
        if (stats.lastfmCalls > MAX_LASTFM_CALLS) throw new SyncError("too_many_calls");
      }
    }

    // The genres phase uses the Last.fm gate, and the art phase uses the Deezer gate. Thus, they run at the same time.
    // They are not necessary for the scrobbles. An error does not stop the run, and the next sync gets the missing data.
    const [genres, art] = await Promise.allSettled([
      this.genres(step, stats, hevyUserId, lastfmName),
      this.art(step, stats, hevyUserId, lastfmName),
    ]);
    // The `sync_run` log event shows the two results.
    stats.genresStopped = genres.status === "rejected";
    stats.artStopped = art.status === "rejected";
    return { status: "done", fit: sample.fit, hevyIncomplete };
  }

  /** The genres phase: the top tags of each artist in the windows of the user that has no tags. All users share the tags (see worker/genres). */
  private async genres(step: WorkflowStep, stats: RunStats, hevyUserId: string, lastfmName: string): Promise<void> {
    const db = this.env.DB;
    const lastfmUser = lastfmName.toLowerCase();
    let tagCalls = 0;
    for (let round = 1; tagCalls < MAX_TAG_CALLS; round++) {
      const plan = await step.do(`genre plan r${round}`, async () => {
        const at = Date.now();
        const artists = await artistsNeedingTags(db, hevyUserId, lastfmUser, GENRE_PLAN_LIMIT);
        const next = artists.slice(0, GENRE_ROUND_ARTISTS);
        const chunks: string[][] = [];
        for (let i = 0; i < next.length; i += GENRE_STEP_ARTISTS) chunks.push(next.slice(i, i + GENRE_STEP_ARTISTS));
        return { remaining: artists.length, chunks, at };
      });
      if (round === 1) stats.extrasAt = Math.min(stats.extrasAt ?? plan.at, plan.at);
      if (plan.remaining === 0) break;

      for (let g = 0; g < plan.chunks.length; g += LASTFM_CONCURRENCY) {
        const group = plan.chunks.slice(g, g + LASTFM_CONCURRENCY);
        const results = await Promise.all(
          group.map((artists, j) =>
            this.gatedStep(step, stats, `genre r${round}.${g + j}`, async () => {
              const ctx = fetchContext(this.env, lastfmName);
              const done = await fetchArtistTags(ctx, artists);
              return { done, calls: ctx.calls };
            }),
          ),
        );
        for (const res of results) {
          tagCalls += res.calls;
          stats.tagCalls += res.calls;
        }
      }
    }
  }

  /**
   * The art phase: the Deezer album art of the scrobbles in the windows of the user that have no Last.fm album art.
   * It searches the album first. It searches the track if the scrobble has no album name, or if the album search found nothing.
   * All users share the results.
   */
  private async art(step: WorkflowStep, stats: RunStats, hevyUserId: string, lastfmName: string): Promise<void> {
    const db = this.env.DB;
    const lastfmUser = lastfmName.toLowerCase();
    let artCalls = 0;
    for (let round = 1; artCalls < MAX_ART_CALLS; round++) {
      const plan = await step.do(`art plan r${round}`, async () => {
        const at = Date.now();
        const keys = await artNeedingLookup(db, hevyUserId, lastfmUser, ART_PLAN_LIMIT);
        const next = keys.slice(0, ART_ROUND_SEARCHES);
        const chunks: ArtKey[][] = [];
        for (let i = 0; i < next.length; i += ART_STEP_SEARCHES) chunks.push(next.slice(i, i + ART_STEP_SEARCHES));
        return { remaining: keys.length, chunks, at };
      });
      if (round === 1) stats.extrasAt = Math.min(stats.extrasAt ?? plan.at, plan.at);
      if (plan.remaining === 0) break;

      const results = await Promise.all(
        plan.chunks.map((keys, j) =>
          this.gatedStep(step, stats, `art r${round}.${j}`, async () => {
            const ctx = fetchContext(this.env, lastfmName);
            const done = await fetchDeezerArt(ctx, keys);
            return { done, calls: ctx.calls };
          }),
        ),
      );
      for (const res of results) {
        artCalls += res.calls;
        stats.artCalls += res.calls;
      }
    }
  }
}
