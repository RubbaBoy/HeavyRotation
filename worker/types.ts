/**
 * API response types. The Worker and the frontend (src/api.ts) use these types.
 * The browser build also uses this file. Do not import Worker runtime modules here.
 */

/** The error codes in API responses. */
export type ApiErrorCode =
  | "not_connected"
  | "session_expired"
  | "user_not_found"
  | "lastfm_private"
  | "invalid_request"
  | "forbidden"
  | "payload_too_large"
  | "not_found"
  | "server_misconfigured"
  | "rate_limited"
  | "upstream_unavailable"
  | "upstream_error";

/**
 * The limit that stopped a request:
 * - "hevy" and "lastfm": the shared limit for calls to that API.
 * - "user": the limit for one Hevy user.
 * - "anon": the limit for one IP address, on routes without a verified identity.
 */
export type RateLimitScope = "hevy" | "lastfm" | "user" | "anon";

/** The body of each API response that does not have a 2xx status. */
export interface ApiErrorBody {
  error: {
    code: ApiErrorCode | "internal_error";
    message: string;
    /**
     * For `rate_limited` and `upstream_unavailable`: the number of seconds to wait before the client sends the request again.
     * The `Retry-After` header has the same value.
     */
    retryAfter?: number;
    /** For `rate_limited`: the limit that stopped the request. For `upstream_unavailable`: the API that failed. */
    scope?: RateLimitScope;
  };
}

/** The response of `GET /api/hevy/me`. */
export interface HevyMeResponse {
  username: string;
  profilePic: string | null;
}

/** The response of `POST /api/lastfm/connect` and `GET /api/lastfm/me`. */
export interface LastfmMeResponse {
  username: string;
}

/** The data of a Last.fm profile, from `user.getInfo`. */
export interface LastfmUserResponse {
  username: string;
  realname: string | null;
  url: string;
  playcount: number;
  /** The registration time, in Unix seconds. */
  registeredAt: number;
  imageUrl: string | null;
}

/** An error code that the client can retry after `retryAfter` seconds. */
export type RetryableCode = "rate_limited" | "upstream_unavailable";

/**
 * The result of the Last.fm check:
 * - "ok": continue with the scrobble sync.
 * - "no_scrobbles": the Last.fm account has no scrobbles in the year. The sync stops.
 * - "no_gym_music": the sampled workouts have no scrobbles. The sync waits for the decision of the user.
 */
export type LastfmFit = "ok" | "no_scrobbles" | "no_gym_music";

/**
 * The status of a sync run:
 * - "queued": the run waits for a free place. Other runs are in progress.
 * - "running": the run gets workouts or music.
 * - "waiting_fit": the Last.fm check found no music in the sampled workouts. The run waits for `POST /api/sync/continue`.
 * - "done": the run is complete.
 * - "stopped": the user stopped the run at the fit question, or did not answer in 1 hour.
 * - "failed": the run stopped because of an error. See `errorCode`.
 * - "cancelled": the user cancelled the run.
 */
export type SyncStatus = "queued" | "running" | "waiting_fit" | "done" | "stopped" | "failed" | "cancelled";

/** The statuses of a run that is not finished. */
export const ACTIVE_SYNC_STATUSES: readonly SyncStatus[] = ["queued", "running", "waiting_fit"];

/** A sync run, from `GET /api/sync` and `POST /api/sync`. Times are Unix seconds. */
export interface SyncRun {
  runId: string;
  status: SyncStatus;
  createdAt: number;
  finishedAt: number | null;
  fit: LastfmFit | null;
  /** True if the run could not get all Hevy workouts, because the Hevy access expired. */
  hevyIncomplete: boolean;
  errorCode: string | null;
  /** For "queued": the number of runs in line before this run. */
  position?: number;
}

/** The response of `GET /api/sync` and `POST /api/sync`. `run` is null if the user has no run. */
export interface SyncRunResponse {
  run: SyncRun | null;
}

/** The part of the sync that a run does now. */
export type SyncPhase = "start" | "workouts" | "check" | "music" | "genres" | "finish";

/** A wait of a sync run for a rate limit or for a temporary upstream error. */
export interface SyncWait {
  /** The time when the run continues, in Unix milliseconds. */
  until: number;
  scope: RateLimitScope;
  reason: RetryableCode;
}

/** The state of a sync run. `GET /api/sync/events` sends one snapshot each time that the state changes. */
export interface SyncSnapshot {
  status: SyncStatus;
  phase: SyncPhase;
  /** Workouts: the Hevy pages that are done. Music: the workouts that are done. Genres: the artists that are done. */
  done: number;
  /**
   * Workouts: the number of Hevy pages. Music: the number of workouts in the scrobble sync.
   * Genres: the number of artists that need tags. 0 if not known yet.
   */
  total: number;
  wait: SyncWait | null;
  fit: LastfmFit | null;
  hevyIncomplete: boolean;
  /** For "failed": the error code. */
  error: string | null;
  /** For "queued": the number of runs in line before this run. */
  position?: number;
}

export interface Track {
  /** The scrobble time, in Unix seconds. */
  playedAt: number;
  artist: string;
  track: string;
  album: string | null;
  /** The URL of the album art on a Last.fm image host, or null. */
  imageUrl: string | null;
  /** The genre of the artist (see worker/genres), or null if the artist has no tags yet or no tag is a genre. */
  genre: string | null;
}

export interface WorkoutWithTracks {
  id: string;
  title: string;
  /** The start time, in Unix seconds. */
  startTime: number;
  /** The end time, in Unix seconds. */
  endTime: number;
  /** True if the Worker fetched the scrobbles of this workout for the connected Last.fm user. */
  tracksFetched: boolean;
  tracks: Track[];
}

/** One entry of a top list. */
export interface RankedItem {
  name: string;
  /** The number of plays during workouts. */
  plays: number;
  /** The time of the most recent play, in Unix seconds. */
  lastPlayedAt: number;
}

/** One entry of the top songs. The fields come from the most recent play of the song. */
export interface RankedSong extends RankedItem {
  artist: string;
  imageUrl: string | null;
  genre: string | null;
}

/** The response of `GET /api/stats`. The data is the cached workouts of the year. */
export interface StatsResponse {
  totals: {
    /** The number of plays during workouts. */
    plays: number;
    /** The number of workouts with one or more plays. */
    workoutsWithMusic: number;
  };
  topGenres: RankedItem[];
  topArtists: RankedItem[];
  topSongs: RankedSong[];
}

/** The response of `GET /api/workouts`. The workouts are in order from newest to oldest. */
export interface WorkoutsResponse {
  workouts: WorkoutWithTracks[];
}
