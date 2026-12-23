import { exports } from "cloudflare:workers";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import { secureHeaders } from "hono/secure-headers";
import { computeStats } from "./analytics";
import { computeWorkoutArtists } from "./analytics/by-workout";
import { computeRecords } from "./analytics/records";
import { computeSession, sessionCards, toDetail, toSummary } from "./analytics/session";
import { computeGenreTrend } from "./analytics/trends";
import { readCookie, removeCookie, writeCookie, type AppEnv, type Ctx } from "./cookies";
import { ensureSchema, nowSeconds } from "./db";
import { ApiError, rateLimited, requireEnv } from "./errors";
import { addWorkoutImage, getWorkoutMediaCount, buildAuthorizeUrl, exchangeCode, HEVY_MAX_MEDIA, HEVY_PAGE_SIZE } from "./hevy";
import { consumeState, endSession, issueState, readSession, redirectUri, startSession, type HevySession } from "./hevy-auth";
import { publicUrl } from "./public-url";
import { getLastfmUser } from "./lastfm";
import { asRetryable, clientIp, take } from "./limits";
import { seal } from "./session";
import { logEvent, userKey } from "./telemetry";
import { findPalette } from "./share/palettes";
import { fetchArt, renderCard, renderNode } from "./share/render";
import { DEFAULT_SESSION_LAYOUT, SESSION_CARDS, SESSION_LAYOUTS, SHARE_CARDS, SHARE_FORMATS, type SessionCard, type SessionLayout, type ShareCard, type ShareFormat } from "./share/options";
import { buildSessionCard, SESSION_SIZE, sessionArtUrls } from "./share/session-templates";
import { countWorkouts, deleteUserData, hasAllWorkouts, MAX_HEVY_PAGES, readExerciseData, readHevyImages, readWorkoutExercises, readWorkouts, recordHevyImage, saveMediaCount } from "./sync";
import { initialSnapshot, reduceSyncEvent, sameSnapshot, TERMINAL_STATUSES, type SyncEvent } from "./sync-events";
import { countRunsSince, deleteRun, finishRun, insertRun, latestRun, queuePosition, runIds } from "./sync-runs";
import { syncTokenPurpose, type SyncParams, type SyncToken } from "./sync-workflow";
import {
  ACTIVE_SYNC_STATUSES,
  type ApiErrorBody,
  type HevyMeResponse,
  type LastfmMeResponse,
  type GenreTrendResponse,
  type PersonalRecordsResponse,
  type RecordKind,
  type SessionDetail,
  type SessionHevyImageResponse,
  type SessionHevyStateResponse,
  type SessionsResponse,
  type StatsResponse,
  type SyncRun,
  type SyncRunResponse,
  type SyncScope,
  type SyncSnapshot,
  type WorkoutArtistsResponse,
} from "./types";
import { gated } from "./upstream-gate";
import { YEAR_START } from "./scrobble-plan";

export { MaintenanceWorkflow } from "./maintenance-workflow";
export { SyncWorkflow } from "./sync-workflow";
export { UpstreamGate } from "./upstream-gate";

const LASTFM_USERNAME = /^[A-Za-z][A-Za-z0-9_-]{1,14}$/;
const LASTFM_COOKIE = "lastfm_user";
const LASTFM_COOKIE_TTL = 365 * 24 * 60 * 60;
const MAX_BODY_BYTES = 1024;
const DAY_SECONDS = 86_400;

const app = new Hono<AppEnv>().basePath("/api");

/* ---------- Middleware ---------- */

// The API responses hold personal data. Browsers and proxies must not cache them.
// An image is the exception: its route lets only the browser of the user keep it for a short time.
app.use(secureHeaders());
app.use(async (c, next) => {
  await next();
  if (!(c.res.ok && c.res.headers.get("Content-Type") === "image/png")) c.header("Cache-Control", "no-store");
});

/**
 * Accepts a request that changes state only if it comes from this origin.
 * This is an additional CSRF defense. The `SameSite=Lax` cookies are the first defense.
 */
app.use(async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const origin = c.req.header("origin");
    const sameOrigin = origin
      ? origin === publicUrl(c).origin
      : c.req.header("sec-fetch-site") === "same-origin";
    if (!sameOrigin) throw new ApiError("forbidden", 403, "Cross-origin requests are not accepted.");
  }
  await next();
});

const smallBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: () => {
    throw new ApiError("payload_too_large", 413, "The request body is too large.");
  },
});

/** Reads a small JSON object from the request body. Returns an empty object if there is no body. */
async function readJson(c: Ctx): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // The error below covers this case.
  }
  throw new ApiError("invalid_request", 400, "The request body must be a JSON object.");
}

/** Applies the IP rate limit. Use it on routes that call an upstream API without a verified identity. */
const anonLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  await take(c.env.RL_ANON, clientIp(c.req.raw), "anon");
  await next();
};

/* ---------- Identity ---------- */

/** Gets the Hevy session of the request, or throws `not_connected`. There is no Hevy call. */
async function requireHevyUser(c: Ctx, options?: { minValidSeconds?: number }): Promise<HevySession> {
  const session = await readSession(c, options);
  if (!session) throw new ApiError("not_connected", 401, "Hevy is not connected.");
  c.set("hevyUserId", session.userId);
  return session;
}

/** Gets the Hevy session and applies the rate limit for that user. */
async function requireLimitedHevyUser(c: Ctx, options?: { minValidSeconds?: number }): Promise<HevySession> {
  const session = await requireHevyUser(c, options);
  await take(c.env.RL_USER, session.userId, "user");
  return session;
}

/** Returns the Last.fm username from the cookie. The client can change the cookie, so the function checks the format each time. */
function lastfmName(c: Ctx): string | null {
  const value = readCookie(c, LASTFM_COOKIE);
  return value && LASTFM_USERNAME.test(value) ? value : null;
}

function requireLastfmName(c: Ctx): string {
  const name = lastfmName(c);
  if (!name) throw new ApiError("not_connected", 401, "Last.fm is not connected.");
  return name;
}

/* ---------- Hevy OAuth ---------- */

/**
 * Starts the OAuth flow. The "Connect with Hevy" button in the frontend opens this URL as a full page.
 * If the IP rate limit stops the request, the Worker sends the user to `/?hevy_error=busy&retry_after=N`.
 */
app.get("/hevy/login", async (c) => {
  const clientId = requireEnv(c.env, "HEVY_CLIENT_ID");
  requireEnv(c.env, "SESSION_SECRET"); // Stop before the redirect to Hevy if the secret is missing.
  try {
    await take(c.env.RL_ANON, clientIp(c.req.raw), "anon");
  } catch (err) {
    if (err instanceof ApiError && err.code === "rate_limited") {
      return c.redirect(`/?hevy_error=busy&retry_after=${err.retryAfter ?? 15}`);
    }
    throw err;
  }
  const state = await issueState(c);
  return c.redirect(buildAuthorizeUrl(clientId, redirectUri(c), state));
});

/**
 * Hevy sends the user to this URL with `?code&state` or `?error=access_denied`. This route always sends the user back to the SPA.
 * The route accepts only an encrypted state cookie from `/hevy/login`. It applies the IP rate limit before the call to Hevy.
 * If the limit stops the request, the Worker sends the user to `/?hevy_error=busy&retry_after=N`.
 */
app.get("/hevy/callback", async (c) => {
  const back = (error?: string) => c.redirect(error ? `/?hevy_error=${encodeURIComponent(error)}` : "/");
  const { code, state, error } = c.req.query();

  const stateOk = await consumeState(c, state);
  if (error) return back(error === "access_denied" ? "access_denied" : "oauth_error");
  if (!stateOk) return back("state_mismatch");
  if (!code) return back("oauth_error");

  try {
    await take(c.env.RL_ANON, clientIp(c.req.raw), "anon");
  } catch (err) {
    if (err instanceof ApiError && err.code === "rate_limited") {
      return c.redirect(`/?hevy_error=busy&retry_after=${err.retryAfter ?? 15}`);
    }
    throw err;
  }

  try {
    const tokens = await exchangeCode(
      requireEnv(c.env, "HEVY_CLIENT_ID"),
      requireEnv(c.env, "HEVY_CLIENT_SECRET"),
      code,
    );
    await startSession(c, tokens);
    return back();
  } catch (err) {
    logEvent("hevy_oauth_failed", { code: err instanceof ApiError ? err.code : "network_error" }, "error");
    return back("oauth_error");
  }
});

/**
 * Deletes the sync runs of the Hevy user (with the encrypted tokens that Cloudflare keeps for them) and the cached data.
 * Then deletes the session cookie.
 */
app.post("/hevy/logout", async (c) => {
  let session: HevySession | null = null;
  try {
    session = await readSession(c);
  } catch (err) {
    // Without a valid session, there is no user whose data the Worker can delete.
    // After a rate limit, the client sends the request again, so the session stays.
    if (!(err instanceof ApiError) || err.code === "rate_limited") throw err;
  }
  if (session) {
    await take(c.env.RL_USER, session.userId, "user");
    const db = c.env.DB;
    await ensureSchema(db);
    const ids = await runIds(db, session.userId);
    for (let i = 0; i < ids.length; i += 100) {
      // `deleteBatch` also stops a run that is in progress. An ID whose instance is past its retention gives an error. Ignore it.
      await exports.SyncWorkflow.deleteBatch(ids.slice(i, i + 100)).catch(() => {
        logEvent("sync_runs_delete_failed", {}, "error");
      });
    }
    await deleteUserData(db, session.userId);
  }
  endSession(c);
  return c.body(null, 204);
});

/** Returns the connected Hevy user. */
app.get("/hevy/me", async (c) => {
  const user = await requireLimitedHevyUser(c);
  return c.json<HevyMeResponse>({ username: user.username, profilePic: user.profilePic });
});

/* ---------- Last.fm ---------- */

/** Checks that the Last.fm user exists, then saves the username in a cookie. */
app.post("/lastfm/connect", smallBody, anonLimit, async (c) => {
  const { username } = await readJson(c);
  if (typeof username !== "string" || !LASTFM_USERNAME.test(username.trim())) {
    throw new ApiError("user_not_found", 404, "No Last.fm user with that name.");
  }
  const res = await gated("lastfm", () => getLastfmUser(c.env.LASTFM_API_KEY, username.trim()));
  if (!res.ok) throw rateLimited("lastfm", res.waitMs / 1000);
  writeCookie(c, LASTFM_COOKIE, res.value.username, LASTFM_COOKIE_TTL);
  return c.json<LastfmMeResponse>({ username: res.value.username });
});

/** Returns the Last.fm username from the cookie. There is no Last.fm call. */
app.get("/lastfm/me", (c) => c.json<LastfmMeResponse>({ username: requireLastfmName(c) }));

app.post("/lastfm/logout", (c) => {
  removeCookie(c, LASTFM_COOKIE);
  return c.body(null, 204);
});

/* ---------- Sync ---------- */

/** A run gets a Hevy access token that is valid for at least this time. */
const SYNC_TOKEN_SECONDS = 45 * 60;
/** After a complete run, a new run starts only after this time. Until then, `POST /api/sync` returns the complete run. */
const RESTART_COOLDOWN = 120;
/** The maximum number of runs that one user can start in DAY_SECONDS. Each run uses the shared limits of Hevy, Last.fm, and Deezer. */
const MAX_DAILY_RUNS = 60;
/** The time between two messages on the event stream when nothing changes. Proxies close streams that are silent for too long. */
const PING_MS = 15_000;

const isActive = (run: SyncRun) => ACTIVE_SYNC_STATUSES.includes(run.status);

/** The response of the sync routes: the newest run of the user, and the state of the year cache. */
async function syncResponse(db: D1Database, hevyUserId: string): Promise<SyncRunResponse> {
  const [run, yearReady] = await Promise.all([latestRun(db, hevyUserId), hasAllWorkouts(db, hevyUserId)]);
  return { run, yearReady };
}

/** Returns the newest sync run of the user. */
app.get("/sync", async (c) => {
  const user = await requireLimitedHevyUser(c);
  await ensureSchema(c.env.DB);
  return c.json<SyncRunResponse>(await syncResponse(c.env.DB, user.userId));
});

/**
 * Starts a sync run, or returns the run that is in progress.
 * The run gets the Hevy access token, encrypted and bound to the run ID. The refresh token stays in the cookie.
 * Body: `{ scope?: "year" | "recent", older?: boolean }`. The default scope is "year".
 * With the "recent" scope, `older: true` gets the Hevy page of workouts after the cached workouts.
 * A user can start MAX_DAILY_RUNS runs in 24 hours. Then the route returns `sync_limit`.
 */
app.post("/sync", smallBody, async (c) => {
  const body = await readJson(c);
  const scope: SyncScope = body.scope === undefined ? "year" : (body.scope as SyncScope);
  if (scope !== "year" && scope !== "recent") throw new ApiError("invalid_request", 400, "scope must be year or recent.");
  if (body.older !== undefined && typeof body.older !== "boolean") throw new ApiError("invalid_request", 400, "older must be true or false.");
  const older = scope === "recent" && body.older === true;
  const lastfm = requireLastfmName(c);
  const session = await requireLimitedHevyUser(c, { minValidSeconds: SYNC_TOKEN_SECONDS });
  const db = c.env.DB;
  await ensureSchema(db);

  const latest = await latestRun(db, session.userId);
  const recent =
    !older &&
    latest?.status === "done" &&
    latest.scope === scope &&
    latest.finishedAt !== null &&
    nowSeconds() - latest.finishedAt < RESTART_COOLDOWN;
  if (latest && (isActive(latest) || recent)) return c.json<SyncRunResponse>(await syncResponse(db, session.userId));

  if ((await countRunsSince(db, session.userId, nowSeconds() - DAY_SECONDS)) >= MAX_DAILY_RUNS) {
    throw new ApiError("sync_limit", 429, "You reached the daily limit of syncs. Try again tomorrow.");
  }

  const runId = `sync-${session.userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 70)}-${Date.now()}`;
  if (!(await insertRun(db, runId, session.userId, lastfm.toLowerCase(), scope))) {
    // Another request started a run at the same time.
    return c.json<SyncRunResponse>(await syncResponse(db, session.userId));
  }
  // The page after the cached workouts. Hevy gives the workouts from newest to oldest.
  const page = older ? Math.min(MAX_HEVY_PAGES, Math.floor((await countWorkouts(db, session.userId)) / HEVY_PAGE_SIZE) + 1) : 1;
  const token: SyncToken = { accessToken: session.accessToken, expiresAt: session.expiresAt };
  const params: SyncParams = {
    hevyUserId: session.userId,
    lastfmName: lastfm,
    sealed: await seal(requireEnv(c.env, "SESSION_SECRET"), syncTokenPurpose(runId), token),
    scope,
    page,
  };
  try {
    await exports.SyncWorkflow.create({ id: runId, params });
  } catch {
    await deleteRun(db, runId);
    logEvent("sync_start_failed", { scope }, "error");
    throw new ApiError("upstream_unavailable", 503, "The sync could not start. It tries again automatically.", {
      retryAfter: 10,
    });
  }
  return c.json<SyncRunResponse>(await syncResponse(db, session.userId));
});

/**
 * Streams the state of the newest run of the user as server-sent events. Each message is a `SyncSnapshot`.
 * The stream replays the history of the run first, so a client that connects again gets the current state.
 * The stream ends when the run is finished. The client never sends a run ID, so a user can only watch their own runs.
 */
app.get("/sync/events", async (c) => {
  const user = await requireLimitedHevyUser(c);
  const db = c.env.DB;
  await ensureSchema(db);
  const run = await latestRun(db, user.userId);
  if (!run) throw new ApiError("not_found", 404, "There is no sync run.");

  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const write = (text: string) => writer.write(encoder.encode(text));
  let snapshot: SyncSnapshot = initialSnapshot(run);
  const send = () => write(`data: ${JSON.stringify(snapshot)}\n\n`);
  const isTerminal = () => TERMINAL_STATUSES.includes(snapshot.status);

  const pump = async () => {
    let ping: ReturnType<typeof setInterval> | undefined;
    let subscription: WorkflowInstanceSubscription | undefined;
    try {
      // The client waits 3 seconds before it connects again.
      await write("retry: 3000\n\n");
      if (isTerminal()) return void (await send());
      try {
        subscription = await (await exports.SyncWorkflow.get(run.runId)).subscribe();
      } catch {
        // The instance does not exist: it was deleted. Close the run, so that the client stops.
        await finishRun(db, run.runId, { status: "failed", errorCode: "lost" });
        snapshot = { ...snapshot, status: "failed", error: "lost", wait: null };
        return void (await send());
      }
      await send();
      ping = setInterval(() => {
        void (async () => {
          if (snapshot.status === "queued") {
            snapshot = { ...snapshot, position: await queuePosition(db, run.createdAt) };
            await send();
          } else {
            await write(": ping\n\n");
          }
        })().catch(() => {});
      }, PING_MS);
      for (;;) {
        const { value, done } = await subscription.next();
        if (done) break;
        const next = reduceSyncEvent(snapshot, value as unknown as SyncEvent);
        if (!sameSnapshot(next, snapshot)) {
          snapshot = next;
          await send();
        }
        if (isTerminal()) break;
      }
    } catch {
      // The client closed the stream.
    } finally {
      if (ping !== undefined) clearInterval(ping);
      subscription?.[Symbol.dispose]();
      await writer.close().catch(() => {});
    }
  };
  void pump();

  return new Response(readable, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" },
  });
});

/** Answers the fit question of a run in "waiting_fit". Body: `{ continue: boolean }`. */
app.post("/sync/continue", smallBody, async (c) => {
  const body = await readJson(c);
  if (typeof body.continue !== "boolean") throw new ApiError("invalid_request", 400, "continue must be true or false.");
  const user = await requireLimitedHevyUser(c);
  await ensureSchema(c.env.DB);
  const run = await latestRun(c.env.DB, user.userId);
  if (run?.status !== "waiting_fit") throw new ApiError("invalid_request", 400, "The sync is not waiting for an answer.");
  const instance = await exports.SyncWorkflow.get(run.runId);
  await instance.sendEvent({ type: "fit", payload: { continue: body.continue } });
  return c.json<SyncRunResponse>(await syncResponse(c.env.DB, user.userId));
});

/** Cancels the run that is in progress. The cache keeps the work that the run did. */
app.post("/sync/cancel", async (c) => {
  const user = await requireLimitedHevyUser(c);
  const db = c.env.DB;
  await ensureSchema(db);
  const run = await latestRun(db, user.userId);
  if (run && isActive(run)) {
    try {
      await (await exports.SyncWorkflow.get(run.runId)).terminate();
    } catch {
      // The run finished, or its instance does not exist.
    }
    await finishRun(db, run.runId, { status: "cancelled" });
    // A cancelled run does not reach its `finish` step, so it writes no `sync_run` event.
    logEvent("sync_cancel", {
      user: await userKey(c.env.SESSION_SECRET, user.userId),
      scope: run.scope,
      afterMs: Math.max(0, Date.now() - run.createdAt * 1000),
    });
  }
  return c.json<SyncRunResponse>(await syncResponse(db, user.userId));
});

/* ---------- Cached data ---------- */

app.get("/workouts", async (c) => {
  const user = await requireLimitedHevyUser(c);
  return c.json(await readWorkouts(c.env.DB, user.userId, lastfmName(c)));
});

app.get("/stats", async (c) => {
  const user = await requireLimitedHevyUser(c);
  const { workouts } = await readWorkouts(c.env.DB, user.userId, lastfmName(c));
  return c.json<StatsResponse>(computeStats(workouts));
});

app.get("/stats/workouts", async (c) => {
  const user = await requireLimitedHevyUser(c);
  const { workouts } = await readWorkouts(c.env.DB, user.userId, lastfmName(c));
  return c.json<WorkoutArtistsResponse>({ workouts: computeWorkoutArtists(workouts) });
});

/** Calculates the PRs of a Hevy user from the cached data. */
async function readRecords(db: D1Database, hevyUserId: string, lastfm: string | null): Promise<PersonalRecordsResponse> {
  const [{ workouts }, { exercises, bests }] = await Promise.all([readWorkouts(db, hevyUserId, lastfm), readExerciseData(db, hevyUserId)]);
  return computeRecords(workouts, exercises, bests);
}

app.get("/stats/prs", async (c) => {
  const user = await requireLimitedHevyUser(c);
  return c.json<PersonalRecordsResponse>(await readRecords(c.env.DB, user.userId, lastfmName(c)));
});

/** The maximum number of genres in a trend series. */
const MAX_TREND_GENRES = 10;

app.get("/trends/genres", async (c) => {
  const { bucket = "month", top = "5", genres } = c.req.query();
  if (bucket !== "month" && bucket !== "week") {
    throw new ApiError("invalid_request", 400, "bucket must be week or month.");
  }
  const topCount = Number(top);
  if (!Number.isInteger(topCount) || topCount < 1 || topCount > MAX_TREND_GENRES) {
    throw new ApiError("invalid_request", 400, `top must be a whole number from 1 to ${MAX_TREND_GENRES}.`);
  }
  const names = genres
    ?.split(",")
    .map((g) => g.trim())
    .filter((g) => g.length > 0);
  if (names && (names.length === 0 || names.length > MAX_TREND_GENRES || names.some((g) => g.length > 100))) {
    throw new ApiError("invalid_request", 400, `genres must have 1 to ${MAX_TREND_GENRES} names.`);
  }

  const user = await requireLimitedHevyUser(c);
  const { workouts } = await readWorkouts(c.env.DB, user.userId, lastfmName(c));
  return c.json<GenreTrendResponse>(
    computeGenreTrend(workouts, { bucket, top: topCount, genres: names, from: YEAR_START, now: nowSeconds() }),
  );
});

/* ---------- Share images ---------- */

/** Returns true if the runtime knows the IANA time zone. */
function validTimeZone(tz: string): boolean {
  if (tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The year of the Wrapped. The share images show it. */
const WRAPPED_YEAR = new Date(YEAR_START * 1000).getUTCFullYear();

/**
 * A PNG of one deck card, to share.
 * Query:
 * - `format`: story or square.
 * - `palette`: an ID from worker/share/palettes.ts.
 * - `workout`: for the workout card, the index in `/api/stats/workouts`.
 * - `kind`: for the record and records cards, heaviest or volume.
 * - `pr`: for the record card, the index in the list of `kind` in `/api/stats/prs`.
 * - `tz`: an IANA time zone for the dates on the image, for example "America/New_York". The default is UTC.
 */
app.get("/share/:card", async (c) => {
  const card = c.req.param("card");
  const {
    format = "story",
    palette: paletteId = "concrete",
    workout: workoutIndex = "0",
    kind = "heaviest",
    pr: prIndex = "0",
    tz = "UTC",
  } = c.req.query();
  if (!SHARE_CARDS.includes(card as ShareCard)) {
    throw new ApiError("invalid_request", 400, `card must be one of ${SHARE_CARDS.join(", ")}.`);
  }
  if (!SHARE_FORMATS.includes(format as ShareFormat)) {
    throw new ApiError("invalid_request", 400, `format must be one of ${SHARE_FORMATS.join(", ")}.`);
  }
  const palette = findPalette(paletteId);
  if (!palette) throw new ApiError("invalid_request", 400, "palette is not a known palette.");
  const index = Number(workoutIndex);
  if (!Number.isInteger(index) || index < 0 || index > 100) {
    throw new ApiError("invalid_request", 400, "workout must be a whole number from 0 to 100.");
  }
  if (kind !== "heaviest" && kind !== "volume") throw new ApiError("invalid_request", 400, "kind must be heaviest or volume.");
  const pr = Number(prIndex);
  if (!Number.isInteger(pr) || pr < 0 || pr > 2) throw new ApiError("invalid_request", 400, "pr must be a whole number from 0 to 2.");
  if (!validTimeZone(tz)) throw new ApiError("invalid_request", 400, "tz must be an IANA time zone.");

  const user = await requireLimitedHevyUser(c);
  const lastfm = lastfmName(c);
  const { workouts } = await readWorkouts(c.env.DB, user.userId, lastfm);
  const stats = computeStats(workouts);
  const isRecord = card === "record" || card === "records";
  const records = isRecord ? (await readRecords(c.env.DB, user.userId, lastfm))[kind as RecordKind] : null;
  const record = card === "record" ? (records?.[pr] ?? null) : null;
  const png = await renderCard(card as ShareCard, format as ShareFormat, palette, {
    year: WRAPPED_YEAR,
    user: user.username,
    stats,
    workout: card === "workout" ? (computeWorkoutArtists(workouts)[index] ?? null) : null,
    songArt: card === "song" ? await fetchArt(stats.topSongs[0]?.imageUrl ?? null) : record ? await fetchArt(record.imageUrl) : null,
    records: card === "records" ? records : record ? [record] : null,
    recordKind: kind as RecordKind,
    timeZone: tz,
  });
  if (!png) throw new ApiError("not_found", 404, "This card has no data to share.");
  return c.body(png.slice().buffer, 200, {
    "Content-Type": "image/png",
    "Cache-Control": "private, max-age=300",
  });
});

/* ---------- Workout images ---------- */

const WORKOUT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Reads the cached workouts of the year with their tracks and their exercises. */
async function readSessionData(db: D1Database, hevyUserId: string, lastfm: string | null) {
  const [{ workouts }, { exercises }] = await Promise.all([readWorkouts(db, hevyUserId, lastfm), readExerciseData(db, hevyUserId)]);
  return { workouts, exercises };
}

/** Reads one cached workout of the year and calculates its session. The function reads only the data of that workout. */
async function readWorkoutSession(db: D1Database, hevyUserId: string, lastfm: string | null, id: string) {
  const [{ workouts }, exercises] = await Promise.all([readWorkouts(db, hevyUserId, lastfm, id), readWorkoutExercises(db, hevyUserId, id)]);
  const workout = workouts[0];
  if (!workout) throw new ApiError("not_found", 404, "This workout is not in the cache.");
  return computeSession(workout, exercises);
}

/** The workouts that the user can make images of. */
app.get("/sessions", async (c) => {
  const user = await requireLimitedHevyUser(c);
  const db = c.env.DB;
  const { workouts, exercises } = await readSessionData(db, user.userId, lastfmName(c));
  const oldest = workouts.at(-1);
  // Hevy has no older workouts of the year when a year sync got all workouts, or when the oldest cached workout is in the first day of the year.
  const canLoadOlder = !(await hasAllWorkouts(db, user.userId)) && workouts.length > 0 && (oldest?.startTime ?? 0) >= YEAR_START + DAY_SECONDS;
  const hevy = await readHevyImages(db, user.userId);
  return c.json<SessionsResponse>({
    workouts: workouts.map((w) => {
      const state = hevy.get(w.id);
      return {
        ...toSummary(computeSession(w, exercises.get(w.id) ?? [])),
        hevyMedia: state?.media ?? null,
        hevyMaxMedia: HEVY_MAX_MEDIA,
        hevySent: (state?.sent ?? []).filter((card): card is SessionCard => SESSION_CARDS.includes(card as SessionCard)),
      };
    }),
    canLoadOlder,
  });
});

/** The music of one workout as text, for the descriptions of its images. */
app.get("/sessions/:id", async (c) => {
  const id = c.req.param("id");
  if (!WORKOUT_ID.test(id)) throw new ApiError("invalid_request", 400, "The workout ID is not valid.");
  const user = await requireLimitedHevyUser(c);
  return c.json<SessionDetail>(toDetail(await readWorkoutSession(c.env.DB, user.userId, lastfmName(c), id)));
});

/** Checks the parameters of a workout image, then renders the image as a PNG. */
async function renderSessionImage(c: Ctx): Promise<{ user: HevySession; id: string; png: Uint8Array }> {
  const { id, card } = c.req.param();
  const { palette: paletteId = "concrete", layout = DEFAULT_SESSION_LAYOUT, tz = "UTC" } = c.req.query();
  if (!SESSION_LAYOUTS.includes(layout as SessionLayout)) {
    throw new ApiError("invalid_request", 400, `layout must be one of ${SESSION_LAYOUTS.join(", ")}.`);
  }
  if (!validTimeZone(tz)) throw new ApiError("invalid_request", 400, "tz must be an IANA time zone.");
  if (!WORKOUT_ID.test(id)) throw new ApiError("invalid_request", 400, "The workout ID is not valid.");
  if (!SESSION_CARDS.includes(card as SessionCard)) {
    throw new ApiError("invalid_request", 400, `card must be one of ${SESSION_CARDS.join(", ")}.`);
  }
  const palette = findPalette(paletteId);
  if (!palette) throw new ApiError("invalid_request", 400, "palette is not a known palette.");

  const user = await requireLimitedHevyUser(c);
  const session = await readWorkoutSession(c.env.DB, user.userId, lastfmName(c), id);
  if (!sessionCards(session).includes(card as SessionCard)) throw new ApiError("not_found", 404, "This workout has no data for this image.");

  const urls = sessionArtUrls(card as SessionCard, session);
  const art = new Map<string, string>();
  (await Promise.all(urls.map((url) => fetchArt(url)))).forEach((data, i) => {
    if (data) art.set(urls[i], data);
  });
  const node = buildSessionCard(card as SessionCard, palette, { session, art, layout: layout as SessionLayout, user: user.username || null, timeZone: tz });
  if (!node) throw new ApiError("not_found", 404, "This workout has no data for this image.");
  return { user, id, png: await renderNode(node, SESSION_SIZE, SESSION_SIZE) };
}

/**
 * Gets the number of images and videos of one workout from Hevy, and saves it in the cache.
 * The user can remove an image in Hevy, so the client calls this route before it shows that a workout is full.
 */
app.get("/sessions/:id/hevy", async (c) => {
  const id = c.req.param("id");
  if (!WORKOUT_ID.test(id)) throw new ApiError("invalid_request", 400, "The workout ID is not valid.");
  const user = await requireLimitedHevyUser(c);
  const res = await gated("hevy", () => getWorkoutMediaCount(user, id));
  if (!res.ok) throw rateLimited("hevy", res.waitMs / 1000);
  const sent = await saveMediaCount(c.env.DB, user.userId, id, res.value);
  return c.json<SessionHevyStateResponse>({
    media: res.value,
    maxMedia: HEVY_MAX_MEDIA,
    sent: sent.filter((card): card is SessionCard => SESSION_CARDS.includes(card as SessionCard)),
  });
});

/**
 * A square PNG (1080 × 1080) of one card of one workout.
 * Query:
 * - `palette`: an ID from worker/share/palettes.ts.
 * - `layout`: "feed" or "share" (see worker/share/options.ts). The default is "feed".
 * - `tz`: an IANA time zone for the date of the "feed" layout. The default is UTC.
 */
app.get("/sessions/:id/:card", async (c) => {
  const { png } = await renderSessionImage(c);
  return c.body(png.slice().buffer, 200, {
    "Content-Type": "image/png",
    "Cache-Control": "private, max-age=300",
  });
});

/**
 * Renders one square image of a workout and adds it to the workout in Hevy. The parameters are those of the GET route.
 * Returns the number of images and videos that the workout has in Hevy.
 *
 * Caution: this route changes the Hevy account of the user. A client must call it only for an action of the user.
 */
app.post("/sessions/:id/:card/hevy", async (c) => {
  const { user, id, png } = await renderSessionImage(c);
  let res;
  try {
    res = await gated("hevy", () => addWorkoutImage(user, id, png));
  } catch (err) {
    // Hevy tells that the workout is full, so the cache gets that number.
    if (err instanceof ApiError && err.status === 409) await saveMediaCount(c.env.DB, user.userId, id, HEVY_MAX_MEDIA);
    throw err;
  }
  if (!res.ok) throw rateLimited("hevy", res.waitMs / 1000);
  await recordHevyImage(c.env.DB, user.userId, id, c.req.param("card"), res.value);
  return c.json<SessionHevyImageResponse>({ media: res.value, maxMedia: HEVY_MAX_MEDIA }, 201);
});

/* ---------- Errors and unknown routes ---------- */

app.notFound((c) => c.json<ApiErrorBody>({ error: { code: "not_found", message: "Unknown API route." } }, 404));

/** Error codes that are a normal state of a visitor. They write no log event. */
const QUIET_CODES: readonly string[] = ["not_connected", "session_expired"];

/**
 * Writes the `api_error` log event of a failed request. The route is the pattern, for example "/api/sessions/:id",
 * so the event holds no workout ID. The event holds the user key only if the request has a valid session cookie.
 */
async function logApiError(c: Ctx, status: number, code: string, scope?: string): Promise<void> {
  // `readSession` can refresh the Hevy tokens. Do not call it here: read the user ID that the route saved.
  const userId = c.get("hevyUserId");
  logEvent(
    "api_error",
    {
      method: c.req.method,
      route: routePath(c, -1),
      status,
      code,
      scope,
      user: userId ? await userKey(c.env.SESSION_SECRET, userId) : undefined,
    },
    status >= 500 ? "error" : "warn",
  );
}

app.onError(async (err, c) => {
  const error = asRetryable(err) ?? err;
  if (error instanceof ApiError) {
    if (!QUIET_CODES.includes(error.code)) await logApiError(c, error.status, error.code, error.scope);
    if (error.code === "session_expired") endSession(c);
    if (error.code === "rate_limited" || error.code === "upstream_unavailable") {
      c.header("Retry-After", String(error.retryAfter ?? 15));
    }
    return c.json<ApiErrorBody>(
      { error: { code: error.code, message: error.message, retryAfter: error.retryAfter, scope: error.scope } },
      error.status,
    );
  }
  await logApiError(c, 500, "internal_error");
  return c.json<ApiErrorBody>({ error: { code: "internal_error", message: "Something went wrong." } }, 500);
});

export default { fetch: app.fetch } satisfies ExportedHandler<Env>;
