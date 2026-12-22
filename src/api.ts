import type {
  ApiErrorBody,
  GenreTrendResponse,
  HevyMeResponse,
  LastfmMeResponse,
  PersonalRecordsResponse,
  RateLimitScope,
  RecordKind,
  RetryableCode,
  SessionDetail,
  SessionHevyImageResponse,
  SessionHevyStateResponse,
  SessionsResponse,
  StatsResponse,
  SyncRunResponse,
  SyncScope,
  SyncSnapshot,
  SyncStatus,
  TrendBucket,
  WorkoutArtistsResponse,
  WorkoutsResponse,
} from "../worker/types";

export type * from "../worker/types";
import type { SessionCard, SessionLayout, ShareCard, ShareFormat } from "../worker/share/options";
export type { SessionCard, SessionLayout, ShareCard, ShareFormat };

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  /** For `rate_limited`: the number of seconds to wait. */
  readonly retryAfter?: number;
  readonly scope?: RateLimitScope;

  constructor(status: number, code: string, message: string, retryAfter?: number, scope?: RateLimitScope) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.scope = scope;
  }
}

/* ---------- Requests ---------- */

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!res.ok || body === null) {
    const err = (body as ApiErrorBody | null)?.error;
    const header = Number(res.headers.get("retry-after"));
    const retryAfter = err?.retryAfter ?? (Number.isFinite(header) && header > 0 ? header : undefined);
    throw new ApiRequestError(
      res.status,
      err?.code ?? "network_error",
      err?.message ?? `Request failed (${res.status}).`,
      retryAfter,
      err?.scope,
    );
  }
  return body as T;
}

const post = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
  request<T>(path, {
    method: "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

/* ---------- Waiting for rate limits ---------- */

export interface WaitInfo {
  /** The time when the request continues, in Unix milliseconds. */
  until: number;
  scope?: RateLimitScope;
  /** The cause of the wait: a rate limit, or a temporary error of Hevy or Last.fm. */
  reason: RetryableCode;
}

export interface WaitOptions {
  /** Called each time a wait starts. */
  onWait?: (info: WaitInfo) => void;
  signal?: AbortSignal;
}

/** Waits for a number of milliseconds. Rejects with an `AbortError` if the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Waits `seconds`, plus 0 to 3 seconds at random. The random part stops waiting clients from all sending at the same time.
 */
export async function waitFor(
  seconds: number,
  scope: RateLimitScope | undefined,
  reason: RetryableCode,
  options: WaitOptions,
): Promise<void> {
  const ms = seconds * 1000 + Math.random() * 3000;
  options.onWait?.({ until: Date.now() + ms, scope, reason });
  await sleep(ms, options.signal);
}

const isRetryable = (code: string): code is RetryableCode => code === "rate_limited" || code === "upstream_unavailable";

/**
 * Runs `step`. If the server sends `rate_limited` or `upstream_unavailable`, waits for `retryAfter` seconds and runs `step` again.
 * There is no limit on the number of attempts. It stops on success, on a different error, or when the signal aborts.
 */
export async function withWait<T>(step: () => Promise<T>, options: WaitOptions = {}): Promise<T> {
  for (;;) {
    options.signal?.throwIfAborted();
    try {
      return await step();
    } catch (err) {
      if (!(err instanceof ApiRequestError) || !isRetryable(err.code)) throw err;
      await waitFor(err.retryAfter ?? 15, err.scope, err.code, options);
    }
  }
}

/* ---------- Hevy ---------- */

/** The URL that starts Hevy OAuth. Open it as a full page. Hevy sends the user back to `/` or to `/?hevy_error=…`. */
export const HEVY_LOGIN_URL = "/api/hevy/login";

/** The message for each `hevy_error` value from a redirect to the SPA. */
export const HEVY_CALLBACK_ERRORS: Record<string, string> = {
  access_denied: "You declined the Hevy connection.",
  state_mismatch: "That sign-in link expired or was already used. Try again.",
  oauth_error: "Hevy sign-in failed. Try again.",
  busy: "Lots of people are signing in right now.",
};

/** Gets the connected Hevy user from the OAuth session cookie. With no session, the function throws `not_connected`. */
export function getHevyMe(options?: WaitOptions): Promise<HevyMeResponse> {
  return withWait(() => request("/api/hevy/me", { signal: options?.signal }), options);
}

/** Deletes the sync runs and the cached data of the Hevy user, and the session cookie. */
export function logoutHevy(): Promise<void> {
  return post<void>("/api/hevy/logout");
}

/* ---------- Last.fm ---------- */

/** Checks the Last.fm username and saves it in a cookie. */
export function connectLastfm(username: string, options?: WaitOptions): Promise<LastfmMeResponse> {
  return withWait(() => post("/api/lastfm/connect", { username }, options?.signal), options);
}

/** Gets the connected Last.fm username, or throws `not_connected`. */
export function getLastfmMe(): Promise<LastfmMeResponse> {
  return request("/api/lastfm/me");
}

export function logoutLastfm(): Promise<void> {
  return post("/api/lastfm/logout");
}

/* ---------- Cached data ---------- */

/** Gets the cached workouts, with the tracks of each workout. */
export function getWorkouts(options?: WaitOptions): Promise<WorkoutsResponse> {
  return withWait(() => request("/api/workouts", { signal: options?.signal }), options);
}

/** Gets the totals and the top lists of the cached workouts (see worker/analytics). */
export function getStats(options?: WaitOptions): Promise<StatsResponse> {
  return withWait(() => request("/api/stats", { signal: options?.signal }), options);
}

/** Gets the top artists of each workout type, with the most frequent types first (see worker/analytics/by-workout.ts). */
export function getWorkoutArtists(options?: WaitOptions): Promise<WorkoutArtistsResponse> {
  return withWait(() => request("/api/stats/workouts", { signal: options?.signal }), options);
}

/** Gets the heaviest PRs and the volume PRs of the year, with the song of each PR (see worker/analytics/records.ts). */
export function getPersonalRecords(options?: WaitOptions): Promise<PersonalRecordsResponse> {
  return withWait(() => request("/api/stats/prs", { signal: options?.signal }), options);
}

export interface GenreTrendParams {
  /** The length of one point. The default is "month". */
  bucket?: TrendBucket;
  /** The number of top genres in the series, from 1 to 10. The default is 5. The Worker ignores it when `genres` is set. */
  top?: number;
  /** The genres of the series, from 1 to 10 names. */
  genres?: readonly string[];
}

/** Gets the plays of each genre in each week or month, for a trend graph (see worker/analytics/trends.ts). */
export function getGenreTrend(params: GenreTrendParams = {}, options?: WaitOptions): Promise<GenreTrendResponse> {
  const query = new URLSearchParams();
  if (params.bucket) query.set("bucket", params.bucket);
  if (params.top !== undefined) query.set("top", String(params.top));
  if (params.genres?.length) query.set("genres", params.genres.join(","));
  const qs = query.toString();
  return withWait(() => request(`/api/trends/genres${qs ? `?${qs}` : ""}`, { signal: options?.signal }), options);
}

/* ---------- Sync ---------- */

/** The statuses of a run that is finished. */
export const TERMINAL_SYNC_STATUSES: readonly SyncStatus[] = ["done", "stopped", "failed", "cancelled"];

/** Gets the newest sync run of the user, or null. */
export function getSync(options?: WaitOptions): Promise<SyncRunResponse> {
  return withWait(() => request("/api/sync", { signal: options?.signal }), options);
}

/**
 * Starts a sync run on the server, or gets the run that is in progress.
 * "year" gets all workouts of the year. "recent" gets the most recent workouts, for the workout images.
 * With "recent", `older` gets the workouts before the cached workouts.
 */
export function startSync(scope: SyncScope = "year", older = false, options?: WaitOptions): Promise<SyncRunResponse> {
  return withWait(() => post("/api/sync", older ? { scope, older } : { scope }, options?.signal), options);
}

/** Answers the fit question of a run that waits for it. */
export function continueSync(proceed: boolean): Promise<SyncRunResponse> {
  return post("/api/sync/continue", { continue: proceed });
}

export function cancelSync(): Promise<SyncRunResponse> {
  return post("/api/sync/cancel");
}

/**
 * Watches the newest sync run. Calls `onSnapshot` each time that its state changes.
 * The browser connects again by itself after a network error. The watch stops when the run is finished.
 * Returns a function that stops the watch.
 */
export function watchSync(onSnapshot: (snapshot: SyncSnapshot) => void, onError: () => void): () => void {
  const source = new EventSource("/api/sync/events");
  source.onmessage = (e: MessageEvent<string>) => {
    const snapshot = JSON.parse(e.data) as SyncSnapshot;
    onSnapshot(snapshot);
    if (TERMINAL_SYNC_STATUSES.includes(snapshot.status)) source.close();
  };
  source.onerror = () => {
    // CLOSED means that the browser does not connect again, for example after a 401 or 404 response.
    if (source.readyState === EventSource.CLOSED) onError();
  };
  return () => source.close();
}

/* ---------- Workout images ---------- */

/** Gets the workouts that the user can make images of, from newest to oldest. */
export function getSessions(options?: WaitOptions): Promise<SessionsResponse> {
  return withWait(() => request("/api/sessions", { signal: options?.signal }), options);
}

/** Gets the music of one workout as text, for the descriptions of its images. */
export function getSessionDetail(id: string, signal?: AbortSignal): Promise<SessionDetail> {
  return withWait(() => request(`/api/sessions/${encodeURIComponent(id)}`, { signal }), { signal });
}

/** Gets the state of one workout in Hevy now: the number of images and videos, and the cards from the app. */
export function getSessionHevyState(id: string, signal?: AbortSignal): Promise<SessionHevyStateResponse> {
  return withWait(() => request(`/api/sessions/${encodeURIComponent(id)}/hevy`, { signal }), { signal });
}

/** Gets one square image of a workout as a PNG blob. It waits and tries again when a rate limit stops the request. */
export function getSessionImage(id: string, card: SessionCard, palette: string, layout: SessionLayout, signal?: AbortSignal): Promise<Blob> {
  const query = new URLSearchParams({ palette, layout, tz: timeZone() });
  return withWait(() => imageRequest(`/api/sessions/${encodeURIComponent(id)}/${card}?${query}`, signal), { signal });
}

/**
 * Adds one square image of a workout to the workout in Hevy. The Worker renders the image again and sends it to Hevy.
 * It waits and tries again only when a rate limit stops the request before Hevy gets the image.
 */
export function addSessionImageToHevy(id: string, card: SessionCard, palette: string, layout: SessionLayout): Promise<SessionHevyImageResponse> {
  const query = new URLSearchParams({ palette, layout, tz: timeZone() });
  return withWait(() => post(`/api/sessions/${encodeURIComponent(id)}/${card}/hevy?${query}`));
}

/* ---------- Share images ---------- */

export interface ShareImageParams {
  card: ShareCard;
  format: ShareFormat;
  /** A palette ID from worker/share/palettes.ts. */
  palette: string;
  /** For the workout card: the index of the workout type in `getWorkoutArtists`. */
  workout?: number;
  /** For the record and records cards: the list of PRs. */
  kind?: RecordKind;
  /** For the record card: the index of the PR in its list. */
  pr?: number;
}

/** The time zone of the browser, for the dates on the share images. */
function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** The URL of a share image (see worker/share). */
export function shareImageUrl({ card, format, palette, workout, kind, pr }: ShareImageParams): string {
  const query = new URLSearchParams({ format, palette });
  if (card === "workout") query.set("workout", String(workout ?? 0));
  if (card === "record" || card === "records") {
    query.set("kind", kind ?? "heaviest");
    query.set("tz", timeZone());
  }
  if (card === "record") query.set("pr", String(pr ?? 0));
  return `/api/share/${card}?${query}`;
}

/** Gets a share image as a PNG blob. */
export function getShareImage(params: ShareImageParams, signal?: AbortSignal): Promise<Blob> {
  return imageRequest(shareImageUrl(params), signal);
}

/** Gets an image from the Worker as a blob. An error response gives an `ApiRequestError`. */
async function imageRequest(url: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const err = ((await res.json().catch(() => null)) as ApiErrorBody | null)?.error;
    throw new ApiRequestError(res.status, err?.code ?? "network_error", err?.message ?? `Request failed (${res.status}).`, err?.retryAfter, err?.scope);
  }
  return res.blob();
}
