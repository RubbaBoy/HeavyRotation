import { topExercises, type ExerciseBest, type WorkoutExercise } from "./analytics/records";
import { clip, ensureSchema, MAX_TEXT, nowSeconds } from "./db";
import { searchAlbumArt, searchTrackArt } from "./deezer";
import { ApiError } from "./errors";
import { artistGenre } from "./genres";
import type { HevyExercise, HevyExerciseHistoryEntry, HevyWorkoutEvent } from "./hevy";
import { getArtistTopTags, getRecentTracks, type RecentTracksPage, type Scrobble } from "./lastfm";
import {
  clipWindow,
  matchScrobbles,
  MAX_RANGE_PAGES,
  MAX_WINDOW_PAGES,
  YEAR_START,
  type FetchRange,
  type PlanWorkout,
} from "./scrobble-plan";
import type { Track, WorkoutsResponse, WorkoutWithTracks } from "./types";
import { gated, type Gated } from "./upstream-gate";

/**
 * The data functions of the sync: they read and write the D1 cache, and fetch scrobbles from Last.fm.
 * The sync Workflow (worker/sync-workflow.ts) and the maintenance Workflow (worker/maintenance-workflow.ts) use them.
 * Each write is idempotent, so a Workflow can run a step again after a failure.
 */

/** The maximum number of Hevy pages in one sync (600 workout events). */
export const MAX_HEVY_PAGES = 60;
/** An incremental sync starts this number of seconds before the start of the last complete sync. */
const CURSOR_OVERLAP = 300;
/** Scrobbles can arrive late. The Worker fetches a window again if it fetched it less than this time after the workout ended. */
export const LATE_SCROBBLE_SECONDS = 60 * 60;

export const toIso = (seconds: number) => new Date(seconds * 1000).toISOString();
const toSeconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/* ---------- Workouts ---------- */

/** The maximum number of exercises and of sets in each exercise that the cache keeps for one workout. */
const MAX_EXERCISES = 50;
const MAX_SETS = 50;

const numberOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Converts the exercises of a Hevy workout to the `workouts.exercises` form. */
export function toExercises(exercises: HevyExercise[] | undefined): WorkoutExercise[] {
  return (exercises ?? [])
    .filter((e) => typeof e?.exercise_template_id === "string" && e.exercise_template_id !== "")
    .slice(0, MAX_EXERCISES)
    .map((e) => ({
      id: clip(e.exercise_template_id),
      title: clip(e.title ?? ""),
      sets: (e.sets ?? []).slice(0, MAX_SETS).map((set) => ({
        type: clip(String(set?.type ?? "normal")),
        kg: numberOrNull(set?.weight_kg),
        reps: numberOrNull(set?.reps),
      })),
    }));
}

export type WorkoutOp =
  | { kind: "upsert"; id: string; title: string; start: number; end: number; updatedAt: string; exercises: WorkoutExercise[]; mediaCount: number }
  | { kind: "delete"; id: string };

/** Converts a Hevy workout event to a database operation. A workout that starts before the year is deleted from the cache. */
export function eventToOp(event: HevyWorkoutEvent): WorkoutOp | null {
  if (event.type === "deleted") return event.id ? { kind: "delete", id: event.id } : null;
  if (event.type !== "updated" || !event.workout?.id) return null;
  const w = event.workout;
  const start = toSeconds(w.start_time);
  const end = toSeconds(w.end_time);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < YEAR_START) return { kind: "delete", id: w.id };
  return {
    kind: "upsert",
    id: w.id,
    title: clip(w.title ?? ""),
    start,
    end: Math.max(start, end),
    updatedAt: clip(w.updated_at ?? ""),
    exercises: toExercises(w.exercises),
    mediaCount: Array.isArray(w.media) ? w.media.length : 0,
  };
}

function opStatements(db: D1Database, hevyUserId: string, op: WorkoutOp): D1PreparedStatement[] {
  if (op.kind === "delete") {
    return [
      db
        .prepare(
          "DELETE FROM scrobble_windows WHERE workout_id = ? AND workout_id IN (SELECT id FROM workouts WHERE hevy_user_id = ?)",
        )
        .bind(op.id, hevyUserId),
      db.prepare("DELETE FROM hevy_images WHERE workout_id = ? AND hevy_user_id = ?").bind(op.id, hevyUserId),
      db.prepare("DELETE FROM workouts WHERE id = ? AND hevy_user_id = ?").bind(op.id, hevyUserId),
    ];
  }
  return [
    db
      .prepare(
        `INSERT INTO workouts (id, hevy_user_id, title, start_time, end_time, updated_at, exercises, media_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, start_time = excluded.start_time,
           end_time = excluded.end_time, updated_at = excluded.updated_at, exercises = excluded.exercises, media_count = excluded.media_count
         WHERE workouts.hevy_user_id = excluded.hevy_user_id`,
      )
      .bind(op.id, hevyUserId, op.title, op.start, op.end, op.updatedAt, JSON.stringify(op.exercises), op.mediaCount),
  ];
}

/** Writes the workouts of one page of Hevy events to the cache. Returns the number of events. */
export async function saveWorkoutEvents(db: D1Database, hevyUserId: string, events: HevyWorkoutEvent[]): Promise<number> {
  const statements = events
    .map(eventToOp)
    .filter((op): op is WorkoutOp => op !== null)
    .flatMap((op) => opStatements(db, hevyUserId, op));
  if (statements.length > 0) await db.batch(statements);
  return events.length;
}

/**
 * Returns the `since` time for the next workout sync: the saved cursor minus an overlap, or the start of the year.
 * If a cached workout has no exercises, it returns the start of the year, so that the sync gets the exercises of all workouts.
 */
export async function workoutSyncSince(db: D1Database, hevyUserId: string): Promise<string> {
  await ensureSchema(db);
  const state = await db
    .prepare(
      `SELECT cursor, EXISTS (SELECT 1 FROM workouts WHERE hevy_user_id = ?1 AND exercises IS NULL) AS missing
       FROM sync_state WHERE hevy_user_id = ?1`,
    )
    .bind(hevyUserId)
    .first<{ cursor: string | null; missing: number }>();
  if (!state?.cursor || state.missing) return toIso(YEAR_START);
  return toIso(Math.max(YEAR_START, toSeconds(state.cursor) - CURSOR_OVERLAP));
}

/** True if a sync got all workouts of the year from Hevy. */
export async function hasAllWorkouts(db: D1Database, hevyUserId: string): Promise<boolean> {
  const row = await db.prepare("SELECT cursor FROM sync_state WHERE hevy_user_id = ?").bind(hevyUserId).first<{ cursor: string | null }>();
  return !!row?.cursor;
}

/** The number of cached workouts of a Hevy user. */
export async function countWorkouts(db: D1Database, hevyUserId: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM workouts WHERE hevy_user_id = ?").bind(hevyUserId).first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Saves the start time of a complete workout sync as the cursor for the next sync.
 * Hevy sent no event for a workout that still has no exercises, so the workout gets an empty list.
 */
export async function finishWorkoutSync(db: D1Database, hevyUserId: string, startedAt: number): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO sync_state (hevy_user_id, cursor) VALUES (?, ?)
         ON CONFLICT (hevy_user_id) DO UPDATE SET cursor = excluded.cursor`,
      )
      .bind(hevyUserId, toIso(startedAt)),
    db.prepare("UPDATE workouts SET exercises = '[]' WHERE hevy_user_id = ? AND exercises IS NULL").bind(hevyUserId),
  ]);
}

/* ---------- Exercise bests ---------- */

/** The cached exercises of the workouts of a Hevy user in the year, and the saved bests before the year. */
export interface ExerciseData {
  /** The exercises of each workout, by workout ID. */
  exercises: Map<string, WorkoutExercise[]>;
  /** The bests before the year, by exercise template ID. */
  bests: Map<string, ExerciseBest>;
}

function parseExercises(json: string): WorkoutExercise[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as WorkoutExercise[]) : [];
  } catch {
    return [];
  }
}

/** Reads the exercise data of a Hevy user. It ignores bests that are not for the current year. */
export async function readExerciseData(db: D1Database, hevyUserId: string): Promise<ExerciseData> {
  await ensureSchema(db);
  const [workouts, bests] = await db.batch<Record<string, unknown>>([
    db
      .prepare("SELECT id, exercises FROM workouts WHERE hevy_user_id = ? AND start_time >= ? AND exercises IS NOT NULL")
      .bind(hevyUserId, YEAR_START),
    db
      .prepare("SELECT exercise_template_id, weight_kg, set_volume FROM exercise_bests WHERE hevy_user_id = ? AND before_time = ?")
      .bind(hevyUserId, YEAR_START),
  ]);
  return {
    exercises: new Map(
      (workouts.results as { id: string; exercises: string }[]).map((r) => [r.id, parseExercises(r.exercises)]),
    ),
    bests: new Map(
      (bests.results as { exercise_template_id: string; weight_kg: number | null; set_volume: number | null }[]).map((r) => [
        r.exercise_template_id,
        { weightKg: r.weight_kg, setVolume: r.set_volume },
      ]),
    ),
  };
}

/** Reads the exercises of one cached workout of a Hevy user. A workout with no saved exercises gives an empty list. */
export async function readWorkoutExercises(db: D1Database, hevyUserId: string, workoutId: string): Promise<WorkoutExercise[]> {
  const row = await db
    .prepare("SELECT exercises FROM workouts WHERE id = ? AND hevy_user_id = ?")
    .bind(workoutId, hevyUserId)
    .first<{ exercises: string | null }>();
  return row?.exercises ? parseExercises(row.exercises) : [];
}

/** Returns the top exercises of a Hevy user that have no saved bests for the current year. */
export async function exercisesNeedingBests(db: D1Database, hevyUserId: string): Promise<string[]> {
  const { exercises, bests } = await readExerciseData(db, hevyUserId);
  return topExercises(exercises.values()).filter((id) => !bests.has(id));
}

/** Saves the best weight and the best set volume of the history of one exercise. Warm-up sets do not count. */
export async function saveExerciseBest(
  db: D1Database,
  hevyUserId: string,
  exerciseTemplateId: string,
  history: HevyExerciseHistoryEntry[],
): Promise<void> {
  let weight: number | null = null;
  let volume: number | null = null;
  for (const entry of history) {
    if (entry.set_type === "warmup") continue;
    const kg = numberOrNull(entry.weight_kg);
    const reps = numberOrNull(entry.reps);
    if (kg === null || kg <= 0) continue;
    weight = Math.max(weight ?? 0, kg);
    if (reps !== null && reps > 0) volume = Math.max(volume ?? 0, kg * reps);
  }
  await db
    .prepare(
      `INSERT INTO exercise_bests (hevy_user_id, exercise_template_id, before_time, weight_kg, set_volume, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (hevy_user_id, exercise_template_id) DO UPDATE SET before_time = excluded.before_time,
         weight_kg = excluded.weight_kg, set_volume = excluded.set_volume, fetched_at = excluded.fetched_at`,
    )
    .bind(hevyUserId, clip(exerciseTemplateId), YEAR_START, weight, volume, nowSeconds())
    .run();
}

/* ---------- Scrobbles ---------- */

/** The SQL condition for a workout `w` that needs a scrobble fetch. `sw` is its window row for the Last.fm user. Parameter ?3: now. */
const NEEDS_FETCH = `(
  sw.workout_id IS NULL
  OR sw.start_time != w.start_time
  OR sw.end_time != MAX(w.start_time, MIN(w.end_time, w.start_time + ${4 * 60 * 60}))
  OR (sw.fetched_at < w.end_time + ${LATE_SCROBBLE_SECONDS} AND ?3 >= w.end_time + ${LATE_SCROBBLE_SECONDS})
)`;

export interface NeedRow {
  id: string;
  start_time: number;
  end_time: number;
  has_window: number;
}

/** Returns the workouts of the user that need a scrobble fetch, oldest first. */
export async function workoutsNeedingFetch(db: D1Database, hevyUserId: string, lastfmUser: string, limit: number) {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.start_time, w.end_time, sw.workout_id IS NOT NULL AS has_window
       FROM workouts w LEFT JOIN scrobble_windows sw ON sw.workout_id = w.id AND sw.lastfm_user = ?2
       WHERE w.hevy_user_id = ?1 AND ${NEEDS_FETCH}
       ORDER BY w.start_time LIMIT ?4`,
    )
    .bind(hevyUserId, lastfmUser, nowSeconds(), limit)
    .all<NeedRow>();
  return results;
}

/** Returns the most recent workouts that ended at least 1 hour ago, with a flag for the ones that need a fetch. */
export async function recentWorkouts(db: D1Database, hevyUserId: string, lastfmUser: string, limit: number) {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.start_time, w.end_time, sw.workout_id IS NOT NULL AS has_window, (${NEEDS_FETCH}) AS needs_fetch
       FROM workouts w LEFT JOIN scrobble_windows sw ON sw.workout_id = w.id AND sw.lastfm_user = ?2
       WHERE w.hevy_user_id = ?1 AND w.end_time <= ?3 - ${LATE_SCROBBLE_SECONDS}
       ORDER BY w.start_time DESC LIMIT ?4`,
    )
    .bind(hevyUserId, lastfmUser, nowSeconds(), limit)
    .all<NeedRow & { needs_fetch: number }>();
  return results;
}

/**
 * Deletes the windows of the workouts of a Hevy user that are for a different Last.fm user.
 * Thus, the cache keeps the scrobbles of one Last.fm user for each Hevy user. The daily cleanup deletes the scrobbles without a window.
 */
export async function dropOtherWindows(db: D1Database, hevyUserId: string, lastfmUser: string): Promise<void> {
  await db
    .prepare("DELETE FROM scrobble_windows WHERE lastfm_user != ?1 AND workout_id IN (SELECT id FROM workouts WHERE hevy_user_id = ?2)")
    .bind(lastfmUser, hevyUserId)
    .run();
}

/** Returns the number of cached scrobbles in a window. */
export async function countScrobbles(db: D1Database, lastfmUser: string, w: PlanWorkout): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM scrobbles WHERE lastfm_user = ? AND played_at BETWEEN ? AND ?")
    .bind(lastfmUser, w.start, w.end)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export function toPlanWorkout(row: NeedRow): PlanWorkout {
  const { start, end } = clipWindow(row.start_time, row.end_time);
  return { id: row.id, start, end, refetch: row.has_window === 1 };
}

/** Writes the scrobbles of the workouts in one batch, and marks their windows as fetched. Discards scrobbles outside the windows. */
async function saveWindows(db: D1Database, lastfmUser: string, workouts: PlanWorkout[], scrobbles: Scrobble[]) {
  const matched = matchScrobbles(workouts, scrobbles);
  const now = nowSeconds();
  const statements: D1PreparedStatement[] = [];
  for (const w of workouts) {
    statements.push(
      db
        .prepare("DELETE FROM scrobbles WHERE lastfm_user = ? AND played_at BETWEEN ? AND ?")
        .bind(lastfmUser, w.start, w.end),
    );
    for (const s of matched.get(w.id) ?? []) {
      statements.push(
        db
          .prepare(
            "INSERT OR IGNORE INTO scrobbles (lastfm_user, played_at, artist, track, album, image_url) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .bind(
            lastfmUser,
            s.playedAt,
            clip(s.artist),
            clip(s.track),
            s.album ? clip(s.album) : null,
            // A cut URL does not work, so a URL that is too long is not stored.
            s.imageUrl && s.imageUrl.length <= MAX_TEXT ? s.imageUrl : null,
          ),
      );
    }
    statements.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO scrobble_windows (workout_id, lastfm_user, start_time, end_time, fetched_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(w.id, lastfmUser, w.start, w.end, now),
    );
  }
  await db.batch(statements);
  return matched;
}

/**
 * Thrown when the Last.fm gate has no slot soon. The Workflow step catches it, and the Workflow sleeps for `waitMs`.
 * The work of the step is not saved, so the step does all of its work again after the sleep.
 */
export class GateWait extends Error {
  readonly wait: Extract<Gated<unknown>, { ok: false }>;
  constructor(wait: Extract<Gated<unknown>, { ok: false }>) {
    super("Waiting for the upstream gate");
    this.wait = wait;
  }
}

export interface FetchContext {
  env: Env;
  /** The lowercase Last.fm username, for the database. */
  lastfmUser: string;
  /** The name to send to Last.fm. */
  lastfmName: string;
  /** The number of upstream calls (Last.fm, or Deezer in the album art functions). */
  calls: number;
}

export function fetchContext(env: Env, lastfmName: string): FetchContext {
  return { env, lastfmUser: lastfmName.toLowerCase(), lastfmName, calls: 0 };
}

/** Gets one page of scrobbles through the Last.fm gate. Throws `GateWait` if the gate has no slot soon. */
export async function fetchPage(
  ctx: FetchContext,
  from: number,
  to: number,
  page: number,
  limit?: number,
): Promise<RecentTracksPage> {
  ctx.calls++;
  const result = await gated("lastfm", () =>
    getRecentTracks(ctx.env.LASTFM_API_KEY, ctx.lastfmName, from, to, page, limit),
  );
  if (!result.ok) throw new GateWait(result);
  return result.value;
}

/** The result of a fetch. `seen` and `span` give the listening density in the fetched time. */
export interface FetchResult {
  /** The number of workouts that the fetch saved. */
  saved: number;
  /** The number of scrobbles in the fetched time, from Last.fm. */
  seen: number;
  /** The length of the fetched time, in seconds. */
  span: number;
  /** The number of scrobbles in the saved windows. */
  matched: number;
}

/** Fetches the scrobbles of one workout window and saves them. */
export async function fetchWindow(ctx: FetchContext, w: PlanWorkout): Promise<FetchResult> {
  const first = await fetchPage(ctx, w.start, w.end, 1);
  const scrobbles = [...first.scrobbles];
  for (let p = 2; p <= Math.min(first.totalPages, MAX_WINDOW_PAGES); p++) {
    scrobbles.push(...(await fetchPage(ctx, w.start, w.end, p)).scrobbles);
  }
  const matched = await saveWindows(ctx.env.DB, ctx.lastfmUser, [w], scrobbles);
  return { saved: 1, seen: first.total, span: w.end - w.start + 1, matched: matched.get(w.id)?.length ?? 0 };
}

/**
 * Fetches the scrobbles of a range and saves them for each workout of the range.
 * If the range has more than MAX_RANGE_PAGES pages, the density estimate was wrong.
 * Then the function fetches each workout window alone.
 */
export async function fetchRange(ctx: FetchContext, range: FetchRange): Promise<FetchResult> {
  if (range.workouts.length === 1) return fetchWindow(ctx, range.workouts[0]);
  const first = await fetchPage(ctx, range.from, range.to, 1);
  const span = range.to - range.from + 1;
  if (first.totalPages > MAX_RANGE_PAGES) {
    let matched = 0;
    for (const w of range.workouts) matched += (await fetchWindow(ctx, w)).matched;
    return { saved: range.workouts.length, seen: first.total, span, matched };
  }
  const scrobbles = [...first.scrobbles];
  for (let p = 2; p <= first.totalPages; p++) {
    scrobbles.push(...(await fetchPage(ctx, range.from, range.to, p)).scrobbles);
  }
  const result = await saveWindows(ctx.env.DB, ctx.lastfmUser, range.workouts, scrobbles);
  let matched = 0;
  for (const list of result.values()) matched += list.length;
  return { saved: range.workouts.length, seen: first.total, span, matched };
}

/* ---------- Artist tags ---------- */

/** The Worker gets the tags of an artist again after this number of seconds. */
export const TAG_TTL = 90 * 24 * 60 * 60;
/** After an error that is specific to an artist, the Worker tries the artist again after this number of seconds. */
const TAG_ERROR_RETRY = 24 * 60 * 60;

/**
 * Returns artists in the fetched windows of the user that have no tags, or tags older than TAG_TTL.
 * Artists with no tags come first.
 */
export async function artistsNeedingTags(
  db: D1Database,
  hevyUserId: string,
  lastfmUser: string,
  limit: number,
): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT s.artist, a.fetched_at
       FROM scrobble_windows sw
       JOIN workouts w ON w.id = sw.workout_id
       JOIN scrobbles s ON s.lastfm_user = sw.lastfm_user AND s.played_at BETWEEN sw.start_time AND sw.end_time
       LEFT JOIN artist_tags a ON a.artist = s.artist
       WHERE sw.lastfm_user = ?1 AND w.hevy_user_id = ?2 AND s.artist != ''
         AND (a.artist IS NULL OR a.fetched_at < ?3)
       ORDER BY a.fetched_at IS NOT NULL, s.artist LIMIT ?4`,
    )
    .bind(lastfmUser, hevyUserId, nowSeconds() - TAG_TTL, limit)
    .all<{ artist: string }>();
  return results.map((r) => r.artist);
}

/** Returns artists of any user that have no tags. The maintenance Workflow uses it. */
export async function artistsMissingTags(db: D1Database, limit: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT s.artist FROM scrobbles s
       WHERE s.artist != '' AND NOT EXISTS (SELECT 1 FROM artist_tags a WHERE a.artist = s.artist)
       LIMIT ?`,
    )
    .bind(limit)
    .all<{ artist: string }>();
  return results.map((r) => r.artist);
}

/**
 * Gets the top tags of each artist through the Last.fm gate, and saves them. Throws `GateWait` if the gate has no slot soon.
 * It skips artists that have tags newer than TAG_TTL, so a step can run again without new calls for the artists that are done.
 * Returns the number of artists that are done.
 */
export async function fetchArtistTags(ctx: FetchContext, artists: string[]): Promise<number> {
  const db = ctx.env.DB;
  const fresh = new Set<string>();
  for (let i = 0; i < artists.length; i += 50) {
    const chunk = artists.slice(i, i + 50);
    const { results } = await db
      .prepare(`SELECT artist FROM artist_tags WHERE fetched_at >= ? AND artist IN (${chunk.map(() => "?").join(", ")})`)
      .bind(nowSeconds() - TAG_TTL, ...chunk)
      .all<{ artist: string }>();
    for (const r of results) fresh.add(r.artist);
  }
  for (const artist of artists) {
    if (fresh.has(artist)) continue;
    ctx.calls++;
    let fetchedAt = nowSeconds();
    let tags: string[];
    try {
      const result = await gated("lastfm", () => getArtistTopTags(ctx.env.LASTFM_API_KEY, artist));
      if (!result.ok) throw new GateWait(result);
      tags = result.value.slice(0, 20).map(clip);
    } catch (err) {
      // Last.fm rejected the request for this artist. Save no tags, and mark the row so that the artist gets a new try after TAG_ERROR_RETRY.
      if (!(err instanceof ApiError && err.code === "upstream_error")) throw err;
      tags = [];
      fetchedAt = fetchedAt - TAG_TTL + TAG_ERROR_RETRY;
    }
    await db
      .prepare(
        `INSERT INTO artist_tags (artist, tags, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT (artist) DO UPDATE SET tags = excluded.tags, fetched_at = excluded.fetched_at`,
      )
      .bind(artist, JSON.stringify(tags), fetchedAt)
      .run();
  }
  return artists.length;
}

/* ---------- Album art ---------- */

/**
 * The Worker searches Deezer again after this number of seconds, if the last search found no album art.
 * A found cover does not expire: the Deezer image URLs contain a hash of the image, so they do not change.
 */
const ART_MISS_TTL = 30 * 24 * 60 * 60;

/**
 * One Deezer search. `title` is the album name for "album", and the track name for "track".
 * The Worker searches the track when the scrobble has no album name, or when the album search found no album art.
 */
export interface ArtKey {
  kind: "album" | "track";
  artist: string;
  title: string;
}

/**
 * The SQL for the searches that the scrobbles in `{source}` need. `{source}` is a subquery with the columns artist, album, and track
 * of scrobbles that have no Last.fm album art. Parameters: ?1 is now, ?2 is the limit.
 * A search is necessary if it has no `deezer_art` row, or if its row is a failed search that is older than ART_MISS_TTL.
 * Searches that were never done come first.
 */
const artLookupSql = (source: string) => `
  WITH src AS (${source}),
  wanted AS (
    SELECT 'album' AS kind, artist, album AS title FROM src WHERE album IS NOT NULL AND album != ''
    UNION
    SELECT 'track', src.artist, src.track FROM src
      LEFT JOIN deezer_art da ON da.kind = 'album' AND da.artist = src.artist AND da.title = src.album
      WHERE src.track != '' AND (src.album IS NULL OR src.album = '' OR (da.artist IS NOT NULL AND da.image_url IS NULL))
  )
  SELECT wanted.kind, wanted.artist, wanted.title FROM wanted
  LEFT JOIN deezer_art d ON d.kind = wanted.kind AND d.artist = wanted.artist AND d.title = wanted.title
  WHERE d.artist IS NULL OR (d.image_url IS NULL AND d.fetched_at < ?1 - ${ART_MISS_TTL})
  ORDER BY d.artist IS NOT NULL, wanted.kind, wanted.artist, wanted.title LIMIT ?2`;

/** Returns the Deezer searches that the scrobbles in the fetched windows of the user need. */
export async function artNeedingLookup(
  db: D1Database,
  hevyUserId: string,
  lastfmUser: string,
  limit: number,
): Promise<ArtKey[]> {
  const { results } = await db
    .prepare(
      artLookupSql(`
        SELECT DISTINCT s.artist, s.album, s.track
        FROM scrobble_windows sw
        JOIN workouts w ON w.id = sw.workout_id
        JOIN scrobbles s ON s.lastfm_user = sw.lastfm_user AND s.played_at BETWEEN sw.start_time AND sw.end_time
        WHERE sw.lastfm_user = ?3 AND w.hevy_user_id = ?4 AND s.image_url IS NULL AND s.artist != ''`),
    )
    .bind(nowSeconds(), limit, lastfmUser, hevyUserId)
    .all<ArtKey>();
  return results;
}

/** Returns the Deezer searches that the scrobbles of all users need. The maintenance Workflow uses it. */
export async function artMissingLookup(db: D1Database, limit: number): Promise<ArtKey[]> {
  const { results } = await db
    .prepare(
      artLookupSql(`
        SELECT DISTINCT artist, album, track FROM scrobbles
        WHERE image_url IS NULL AND artist != ''`),
    )
    .bind(nowSeconds(), limit)
    .all<ArtKey>();
  return results;
}

/**
 * Does each Deezer search through the Deezer gate, and saves the result for all users. Throws `GateWait` if the gate has no slot soon.
 * It skips searches with a current result, so a step can run again without new calls for the searches that are done.
 * Returns the number of searches that are done.
 */
export async function fetchDeezerArt(ctx: FetchContext, keys: ArtKey[]): Promise<number> {
  const db = ctx.env.DB;
  const now = nowSeconds();
  const fresh = new Set<string>();
  const id = (k: ArtKey) => `${k.kind}\u0000${k.artist}\u0000${k.title}`;
  if (keys.length > 0) {
    const rows = await db.batch<{ image_url: string | null; fetched_at: number }>(
      keys.map((k) =>
        db
          .prepare("SELECT image_url, fetched_at FROM deezer_art WHERE kind = ? AND artist = ? AND title = ?")
          .bind(k.kind, k.artist, k.title),
      ),
    );
    keys.forEach((k, i) => {
      const row = rows[i]?.results[0];
      if (row && (row.image_url !== null || row.fetched_at >= now - ART_MISS_TTL)) fresh.add(id(k));
    });
  }
  for (const k of keys) {
    if (fresh.has(id(k))) continue;
    ctx.calls++;
    let imageUrl: string | null;
    try {
      const search = k.kind === "album" ? searchAlbumArt : searchTrackArt;
      const result = await gated("deezer", () => search(k.artist, k.title));
      if (!result.ok) throw new GateWait(result);
      imageUrl = result.value && result.value.length <= MAX_TEXT ? result.value : null;
    } catch (err) {
      // Deezer rejected this request. Save a failed search. The search gets a new try after ART_MISS_TTL.
      if (!(err instanceof ApiError && err.code === "upstream_error")) throw err;
      imageUrl = null;
    }
    await db
      .prepare(
        `INSERT INTO deezer_art (kind, artist, title, image_url, fetched_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (kind, artist, title) DO UPDATE SET image_url = excluded.image_url, fetched_at = excluded.fetched_at`,
      )
      .bind(k.kind, k.artist, k.title, imageUrl, nowSeconds())
      .run();
  }
  return keys.length;
}

/** Converts the stored tags of an artist to a genre. Returns null if the artist has no tags yet or no tag is a genre. */
function genreFromTags(json: string | null): string | null {
  if (!json) return null;
  try {
    const tags: unknown = JSON.parse(json);
    return Array.isArray(tags) ? artistGenre(tags.filter((t): t is string => typeof t === "string")) : null;
  } catch {
    return null;
  }
}

export interface ProfileRow {
  year_total: number;
  checked_at: number;
}

export async function readProfile(db: D1Database, lastfmUser: string): Promise<ProfileRow | null> {
  return db
    .prepare("SELECT year_total, checked_at FROM lastfm_profiles WHERE lastfm_user = ?")
    .bind(lastfmUser)
    .first<ProfileRow>();
}

export async function saveProfile(db: D1Database, lastfmUser: string, profile: ProfileRow): Promise<void> {
  await db
    .prepare("INSERT OR REPLACE INTO lastfm_profiles (lastfm_user, year_total, checked_at) VALUES (?, ?, ?)")
    .bind(lastfmUser, profile.year_total, profile.checked_at)
    .run();
}

/* ---------- Read and delete ---------- */

/** Returns the cached workouts of the user, newest first, with the scrobbles in each fetched window. */
export async function readWorkouts(
  db: D1Database,
  hevyUserId: string,
  lastfmName: string | null,
  /** With an ID, the function reads only this workout. */
  workoutId?: string,
): Promise<WorkoutsResponse> {
  await ensureSchema(db);
  const { results: rows } = await db
    .prepare(
      `SELECT id, title, start_time, end_time FROM workouts
       WHERE hevy_user_id = ?1 AND start_time >= ?2 AND (?3 IS NULL OR id = ?3) ORDER BY start_time DESC LIMIT 1000`,
    )
    .bind(hevyUserId, YEAR_START, workoutId ?? null)
    .all<{ id: string; title: string; start_time: number; end_time: number }>();

  const workouts = new Map<string, WorkoutWithTracks>();
  for (const r of rows) {
    workouts.set(r.id, {
      id: r.id,
      title: r.title,
      startTime: r.start_time,
      endTime: r.end_time,
      tracksFetched: false,
      tracks: [],
    });
  }

  if (lastfmName) {
    const lastfmUser = lastfmName.toLowerCase();
    const [windows, tracks] = await db.batch<Record<string, unknown>>([
      db
        .prepare(
          `SELECT sw.workout_id FROM scrobble_windows sw JOIN workouts w ON w.id = sw.workout_id
           WHERE sw.lastfm_user = ?1 AND w.hevy_user_id = ?2 AND (?3 IS NULL OR w.id = ?3)`,
        )
        .bind(lastfmUser, hevyUserId, workoutId ?? null),
      db
        .prepare(
          `SELECT sw.workout_id, s.played_at, s.artist, s.track, s.album, COALESCE(s.image_url, da.image_url, dt.image_url) AS image_url, a.tags
           FROM scrobble_windows sw
           JOIN workouts w ON w.id = sw.workout_id
           JOIN scrobbles s ON s.lastfm_user = sw.lastfm_user AND s.played_at BETWEEN sw.start_time AND sw.end_time
           LEFT JOIN artist_tags a ON a.artist = s.artist
           LEFT JOIN deezer_art da ON da.kind = 'album' AND da.artist = s.artist AND da.title = s.album
           LEFT JOIN deezer_art dt ON dt.kind = 'track' AND dt.artist = s.artist AND dt.title = s.track
           WHERE sw.lastfm_user = ?1 AND w.hevy_user_id = ?2 AND (?3 IS NULL OR w.id = ?3)
           ORDER BY s.played_at`,
        )
        .bind(lastfmUser, hevyUserId, workoutId ?? null),
    ]);
    /** The genre of each artist. The tags of an artist are the same in each row, so the conversion runs one time for each artist. */
    const genres = new Map<string, string | null>();
    for (const row of windows.results as { workout_id: string }[]) {
      const w = workouts.get(row.workout_id);
      if (w) w.tracksFetched = true;
    }
    for (const row of tracks.results as {
      workout_id: string;
      played_at: number;
      artist: string;
      track: string;
      album: string | null;
      image_url: string | null;
      tags: string | null;
    }[]) {
      let genre = genres.get(row.artist);
      if (genre === undefined) {
        genre = genreFromTags(row.tags);
        genres.set(row.artist, genre);
      }
      const track: Track = {
        playedAt: row.played_at,
        artist: row.artist,
        track: row.track,
        album: row.album,
        imageUrl: row.image_url,
        genre,
      };
      workouts.get(row.workout_id)?.tracks.push(track);
    }
  }
  return { workouts: [...workouts.values()] };
}

/**
 * Deletes the cached workouts, windows, sync state, sync runs, and exercise bests of a Hevy user.
 * Scrobbles stay, because they are public Last.fm data. The maintenance Workflow deletes scrobbles that no window covers.
 * The `sync_starts` rows stay for the daily limit of runs. The maintenance Workflow deletes them after 1 day.
 */
export async function deleteUserData(db: D1Database, hevyUserId: string): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db
      .prepare("DELETE FROM scrobble_windows WHERE workout_id IN (SELECT id FROM workouts WHERE hevy_user_id = ?)")
      .bind(hevyUserId),
    db.prepare("DELETE FROM workouts WHERE hevy_user_id = ?").bind(hevyUserId),
    db.prepare("DELETE FROM hevy_images WHERE hevy_user_id = ?").bind(hevyUserId),
    db.prepare("DELETE FROM sync_state WHERE hevy_user_id = ?").bind(hevyUserId),
    db.prepare("DELETE FROM sync_runs WHERE hevy_user_id = ?").bind(hevyUserId),
    db.prepare("DELETE FROM exercise_bests WHERE hevy_user_id = ?").bind(hevyUserId),
  ]);
}

/** What the cache knows about the images of one workout in Hevy. */
export interface HevyImageState {
  /** The number of images and videos of the workout in Hevy, or null if no sync saved it. */
  media: number | null;
  /** The cards that the app added to the workout in Hevy. */
  sent: string[];
}

/** Reads the Hevy image state of each cached workout of a user, by workout ID. */
export async function readHevyImages(db: D1Database, hevyUserId: string): Promise<Map<string, HevyImageState>> {
  await ensureSchema(db);
  const [counts, sent] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT id, media_count FROM workouts WHERE hevy_user_id = ?").bind(hevyUserId),
    db.prepare("SELECT workout_id, card FROM hevy_images WHERE hevy_user_id = ? ORDER BY sent_at").bind(hevyUserId),
  ]);
  const states = new Map<string, HevyImageState>();
  for (const row of counts.results as { id: string; media_count: number | null }[]) states.set(row.id, { media: row.media_count, sent: [] });
  for (const row of sent.results as { workout_id: string; card: string }[]) states.get(row.workout_id)?.sent.push(row.card);
  return states;
}

/** Records that the app added a card to a workout in Hevy, and saves the number of images and videos that Hevy returned. */
export async function recordHevyImage(db: D1Database, hevyUserId: string, workoutId: string, card: string, media: number): Promise<void> {
  await db.batch([
    db
      .prepare("INSERT INTO hevy_images (workout_id, hevy_user_id, card, sent_at) VALUES (?, ?, ?, ?) ON CONFLICT (workout_id, card) DO UPDATE SET sent_at = excluded.sent_at")
      .bind(workoutId, hevyUserId, card, Math.floor(Date.now() / 1000)),
    db.prepare("UPDATE workouts SET media_count = ? WHERE id = ? AND hevy_user_id = ?").bind(media, workoutId, hevyUserId),
  ]);
}

/**
 * Saves the number of images and videos of a workout in Hevy. Returns the cards that the app added to the workout.
 * A workout with no images in Hevy has no cards from the app, so the records of its cards are deleted.
 */
export async function saveMediaCount(db: D1Database, hevyUserId: string, workoutId: string, media: number): Promise<string[]> {
  await ensureSchema(db);
  const update = db.prepare("UPDATE workouts SET media_count = ? WHERE id = ? AND hevy_user_id = ?").bind(media, workoutId, hevyUserId);
  if (media === 0) {
    await db.batch([update, db.prepare("DELETE FROM hevy_images WHERE workout_id = ? AND hevy_user_id = ?").bind(workoutId, hevyUserId)]);
    return [];
  }
  const [, sent] = await db.batch<{ card: string }>([
    update,
    db.prepare("SELECT card FROM hevy_images WHERE workout_id = ? AND hevy_user_id = ? ORDER BY sent_at").bind(workoutId, hevyUserId),
  ]);
  return sent.results.map((row) => row.card);
}
