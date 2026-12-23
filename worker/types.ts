/**
 * API response types. The Worker and the frontend (src/api.ts) use these types.
 * The browser build also uses this file. Do not import Worker runtime modules here.
 */

import type { SessionCard } from "./share/options";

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
  | "sync_limit"
  | "upstream_unavailable"
  | "upstream_error";

/**
 * The limit that stopped a request:
 * - "hevy", "lastfm", and "deezer": the shared limit for calls to that API.
 * - "user": the limit for one Hevy user.
 * - "anon": the limit for one IP address, on routes without a verified identity.
 */
export type RateLimitScope = "hevy" | "lastfm" | "deezer" | "user" | "anon";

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
 * - "cancelled": the user canceled the run.
 */
export type SyncStatus = "queued" | "running" | "waiting_fit" | "done" | "stopped" | "failed" | "cancelled";

/** The statuses of a run that is not finished. */
export const ACTIVE_SYNC_STATUSES: readonly SyncStatus[] = ["queued", "running", "waiting_fit"];

/**
 * The data that a sync run gets:
 * - "year": all workouts of the year, for the Wrapped.
 * - "recent": one Hevy page of workouts (a maximum of 10), for the workout images.
 */
export type SyncScope = "year" | "recent";

/** A sync run, from `GET /api/sync` and `POST /api/sync`. Times are Unix seconds. */
export interface SyncRun {
  runId: string;
  scope: SyncScope;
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
  /** True if a sync got all workouts of the year from Hevy. Then the app can show the Wrapped from the cache. */
  yearReady: boolean;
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
export interface SyncProgress {
  done: number;
  total: number;
}

export interface SyncSnapshot {
  status: SyncStatus;
  phase: SyncPhase;
  /**
   * Workouts: the Hevy pages that are done. Music: the workouts that are done.
   * Genres: the artists and the Deezer searches for album art that are done (see `parts`).
   */
  done: number;
  /**
   * Workouts: the number of Hevy pages. Music: the number of workouts in the scrobble sync.
   * Genres: the number of artists that need tags, plus the number of Deezer searches. 0 if not known yet.
   */
  total: number;
  /** Genres: the progress of the tags and the album art. They run at the same time. `done` and `total` are the sums. */
  parts?: { genres: SyncProgress; art: SyncProgress };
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
  /** The URL of the album art, or null. It is on a Last.fm image host, or on a Deezer image host if Last.fm has no album art. */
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

/** One workout in the list of the workout images. */
export interface SessionSummary {
  /** The Hevy workout ID. */
  id: string;
  title: string;
  /** The start time, in Unix seconds. */
  startTime: number;
  /** The length of the workout, in minutes. */
  minutes: number;
  /** The number of plays in the workout. */
  plays: number;
  /** The images that the workout has (see worker/share/session-templates.ts). The list is empty for a workout with no plays. */
  cards: SessionCard[];
  /** The number of images and videos of the workout in Hevy at the last sync or the last upload, or null if the cache does not have it. */
  hevyMedia: number | null;
  /** The maximum number of images and videos that Hevy keeps for one workout. */
  hevyMaxMedia: number;
  /** The cards that the app added to the workout in Hevy. */
  hevySent: SessionCard[];
}

/** The response of `GET /api/sessions/:id`: the music of one workout as text, for the descriptions of its images. */
export interface SessionDetail {
  id: string;
  /** The genre with the most plays, or null. */
  topGenre: string | null;
  /** The number of different artists. */
  artistCount: number;
  /** The artists, the most plays first. A maximum of 20 names. */
  artists: string[];
  /** The songs in play order, each as "Artist – Track". A maximum of 20 songs. */
  songs: string[];
  /** The song with the most plays, if it has 2 or more plays. */
  repeat: { name: string; artist: string; plays: number } | null;
}

/** The response of `GET /api/sessions`. The workouts are the cached workouts of the year, in order from newest to oldest. */
export interface SessionsResponse {
  workouts: SessionSummary[];
  /** True if Hevy can have older workouts of the year that the cache does not have. */
  canLoadOlder: boolean;
}

/** The response of `GET /api/sessions/:id/hevy`: the state of one workout in Hevy now. */
export interface SessionHevyStateResponse {
  /** The number of images and videos that the workout has in Hevy. */
  media: number;
  /** The maximum number of images and videos that Hevy keeps for one workout. */
  maxMedia: number;
  /** The cards that the app added to the workout in Hevy. */
  sent: SessionCard[];
}

/** The response of `POST /api/sessions/:id/:card/hevy`. */
export interface SessionHevyImageResponse {
  /** The number of images and videos that the workout has in Hevy, with the new image. */
  media: number;
  /** The maximum number of images and videos that Hevy keeps for one workout. */
  maxMedia: number;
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

/**
 * The top artists of one workout type. A workout type is all cached workouts with the same title.
 * The Worker compares the titles without case and without spaces at the start and the end.
 */
export interface WorkoutArtists {
  /** The title of the most recent workout of the type. */
  title: string;
  /** The number of workouts of the type, with music or not. */
  workouts: number;
  /** The number of workouts of the type with one or more plays. */
  workoutsWithMusic: number;
  /** The number of plays during the workouts of the type. */
  plays: number;
  /** The start time of the most recent workout of the type, in Unix seconds. */
  lastWorkoutAt: number;
  /** The top 5 artists of the type, by plays. */
  topArtists: RankedItem[];
}

/**
 * The response of `GET /api/stats/workouts`. The list has only the workout types with one or more plays.
 * Order: the most workouts first. Then, the most recent workout first. Then, the order of the titles.
 */
export interface WorkoutArtistsResponse {
  workouts: WorkoutArtists[];
}

/** The length of one point of a trend: one week (from Monday 00:00 UTC) or one calendar month (UTC). */
export type TrendBucket = "week" | "month";

/** One point of the genre trend. For each point, `total` = the sum of `counts` + `other` + `unknown`. */
export interface GenreTrendPoint {
  /** The start of the bucket, in Unix seconds (included). */
  start: number;
  /** The end of the bucket, in Unix seconds (not included). */
  end: number;
  /** The number of plays in the bucket. */
  total: number;
  /** The plays of each genre in `GenreTrendResponse.genres`, in the same order. */
  counts: number[];
  /** The plays of genres that are not in `GenreTrendResponse.genres`. */
  other: number;
  /** The plays of artists that have no genre. */
  unknown: number;
}

/**
 * The response of `GET /api/trends/genres`. `points` has one entry for each bucket from the start of the year
 * to the bucket that contains the current time. Buckets with no plays are in the list.
 * With `bucket=week`, the first bucket can start before 1 January, but it contains only plays of the year.
 */
export interface GenreTrendResponse {
  bucket: TrendBucket;
  /** The genres of the series, in the order of the overall plays (the most plays first). */
  genres: string[];
  points: GenreTrendPoint[];
}

/** The two kinds of PR. "heaviest": the heaviest working set. "volume": the highest weight × reps of one working set. */
export type RecordKind = "heaviest" | "volume";

/**
 * One PR: a working set that beat the best set of the exercise before it. Warm-up sets do not count.
 * The weights are in kg. The app shows them in lb.
 */
export interface PersonalRecord {
  kind: RecordKind;
  /** The Hevy exercise name, for example "Bench Press (Barbell)". */
  exercise: string;
  /** The title of the workout of the PR. */
  workoutTitle: string;
  /** The start time of the workout of the PR, in Unix seconds. */
  workoutStart: number;
  /** The weight of the PR set, in kg. */
  weightKg: number;
  /** The reps of the PR set, or null if Hevy has no value. */
  reps: number | null;
  /** The PR value: kg for "heaviest", kg × reps for "volume". */
  value: number;
  /** The best value before the PR, in the same unit as `value`. */
  previous: number;
  /** The gain over `previous`, as a fraction. For example, 0.1 is 10% more. */
  gain: number;
  /** The artist with the most plays in the workout of the PR. */
  artist: string;
  /** The plays of `artist` in the workout. */
  artistPlays: number;
  /** The plays of all songs in the workout. */
  workoutPlays: number;
  /** The song of `artist` with the most plays in the workout. */
  track: string;
  /** The URL of the album art of `track`, or null. */
  imageUrl: string | null;
}

/**
 * The response of `GET /api/stats/prs`. Each list has a maximum of 3 PRs, the largest gain first, and one PR for each exercise.
 * Only the top exercises can have PRs, and only workouts with music count (see worker/analytics/records.ts).
 */
export interface PersonalRecordsResponse {
  heaviest: PersonalRecord[];
  volume: PersonalRecord[];
}
