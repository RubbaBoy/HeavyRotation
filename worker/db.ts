/**
 * The D1 cache. It holds workouts, scrobbles, and the status of sync runs. It never holds credentials.
 *
 * Rules:
 * - Use prepared statements with `.bind()` for each query. Do not put values into SQL text.
 * - Write only data that the Worker got from Hevy, Last.fm, or Deezer. Do not write values from the request body.
 * - Store only the fields that the app shows or derives values from. Cut each string to MAX_TEXT characters.
 *
 * Times are Unix seconds. Last.fm usernames are lowercase.
 */
const SCHEMA = [
  // `media_count` is the number of images and videos of the workout in Hevy. It is NULL until a sync saves it.
  // `exercises` is a JSON array of WorkoutExercise (see worker/sync.ts), in workout order.
  // It is NULL until a sync saves the exercises of the workout. Then the next sync gets all workouts of the year (see workoutSyncSince).
  `CREATE TABLE IF NOT EXISTS workouts (
    id TEXT PRIMARY KEY,
    hevy_user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    exercises TEXT,
    media_count INTEGER
  )`,
  // The images that the app added to a workout in Hevy. `card` is an ID from SESSION_CARDS (see worker/share/options.ts).
  `CREATE TABLE IF NOT EXISTS hevy_images (
    workout_id TEXT NOT NULL,
    hevy_user_id TEXT NOT NULL,
    card TEXT NOT NULL,
    sent_at INTEGER NOT NULL,
    PRIMARY KEY (workout_id, card)
  )`,
  `CREATE INDEX IF NOT EXISTS workouts_user_start ON workouts (hevy_user_id, start_time)`,
  `CREATE TABLE IF NOT EXISTS scrobbles (
    lastfm_user TEXT NOT NULL,
    played_at INTEGER NOT NULL,
    artist TEXT NOT NULL,
    track TEXT NOT NULL,
    album TEXT,
    image_url TEXT,
    PRIMARY KEY (lastfm_user, played_at, artist, track)
  )`,
  `CREATE INDEX IF NOT EXISTS scrobbles_artist ON scrobbles (artist)`,
  `CREATE TABLE IF NOT EXISTS scrobble_windows (
    workout_id TEXT NOT NULL,
    lastfm_user TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL,
    fetched_at INTEGER NOT NULL,
    PRIMARY KEY (workout_id, lastfm_user)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_state (
    hevy_user_id TEXT PRIMARY KEY,
    cursor TEXT
  )`,
  // One row for each sync run (see worker/sync-workflow.ts). The status is a copy of the Workflow state for fast reads.
  `CREATE TABLE IF NOT EXISTS sync_runs (
    run_id TEXT PRIMARY KEY,
    hevy_user_id TEXT NOT NULL,
    lastfm_user TEXT NOT NULL,
    status TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'year',
    fit TEXT,
    hevy_incomplete INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS sync_runs_user ON sync_runs (hevy_user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS sync_runs_status ON sync_runs (status, created_at)`,
  // A user has a maximum of one run that is not finished. Two requests at the same time cannot start two runs.
  `CREATE UNIQUE INDEX IF NOT EXISTS sync_runs_active ON sync_runs (hevy_user_id)
    WHERE status IN ('queued', 'running', 'waiting_fit')`,
  // One row for each run that a user started, for the daily limit of runs (see countRunsSince in worker/sync-runs.ts).
  // The rows stay when the user disconnects Hevy, so that a new connection does not reset the limit. The daily cleanup deletes them after 1 day.
  `CREATE TABLE IF NOT EXISTS sync_starts (
    run_id TEXT PRIMARY KEY,
    hevy_user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sync_starts_user ON sync_starts (hevy_user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS lastfm_profiles (
    lastfm_user TEXT PRIMARY KEY,
    year_total INTEGER NOT NULL,
    checked_at INTEGER NOT NULL
  )`,
  // The Last.fm top tags of each artist, for all users. The genre comes from the tags (see worker/genres).
  // `artist` is the name exactly as in `scrobbles.artist`. `tags` is a JSON array of lowercase tag names,
  // highest weight first, with a weight of 10 or more. It is [] if Last.fm has no such tags or does not know the artist.
  `CREATE TABLE IF NOT EXISTS artist_tags (
    artist TEXT PRIMARY KEY,
    tags TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  )`,
  // The results of Deezer searches for album art, for all users (see fetchDeezerArt in worker/sync.ts). The Worker searches
  // only for scrobbles that have no Last.fm album art. `kind` is "album" or "track". `artist` is the name exactly as in `scrobbles.artist`.
  // `title` is `scrobbles.album` for "album", and `scrobbles.track` for "track". `image_url` is NULL if Deezer has no match.
  `CREATE TABLE IF NOT EXISTS deezer_art (
    kind TEXT NOT NULL,
    artist TEXT NOT NULL,
    title TEXT NOT NULL,
    image_url TEXT,
    fetched_at INTEGER NOT NULL,
    PRIMARY KEY (kind, artist, title)
  )`,
  // The best sets of one exercise template that a Hevy user did before `before_time`, from the Hevy exercise history.
  // The PRs of the year are sets that beat these values. Warm-up sets do not count.
  // `weight_kg` is the heaviest weight. `set_volume` is the highest weight x reps of one set. Each is NULL if no set has a value.
  // The Worker gets the history again when `before_time` is not the start of the current year.
  `CREATE TABLE IF NOT EXISTS exercise_bests (
    hevy_user_id TEXT NOT NULL,
    exercise_template_id TEXT NOT NULL,
    before_time INTEGER NOT NULL,
    weight_kg REAL,
    set_volume REAL,
    fetched_at INTEGER NOT NULL,
    PRIMARY KEY (hevy_user_id, exercise_template_id)
  )`,
];

/** Columns that the SCHEMA tables have, but that a database from an older schema does not have. */
const ADDED_COLUMNS = [
  { table: "scrobbles", column: "image_url", type: "TEXT" },
  { table: "workouts", column: "exercises", type: "TEXT" },
  { table: "workouts", column: "media_count", type: "INTEGER" },
  { table: "sync_runs", column: "scope", type: "TEXT NOT NULL DEFAULT 'year'" },
];

export const MAX_TEXT = 300;

/** Cuts a string to MAX_TEXT characters. */
export function clip(value: string): string {
  return value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) : value;
}

let ready: Promise<void> | null = null;

/** Adds the ADDED_COLUMNS that a table does not have. Two isolates can add the same column at the same time, so a duplicate column is not an error. */
async function addColumns(db: D1Database): Promise<void> {
  for (const { table, column, type } of ADDED_COLUMNS) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    if (results.some((c) => c.name === column)) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    } catch (err) {
      if (!String(err).includes("duplicate column name")) throw err;
    }
  }
}

/** Creates the tables and columns if they do not exist. It runs one time in each isolate. If it fails, the next call tries again. */
export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = db
      .batch(SCHEMA.map((sql) => db.prepare(sql)))
      .then(() => addColumns(db));
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

export const nowSeconds = (): number => Math.floor(Date.now() / 1000);
