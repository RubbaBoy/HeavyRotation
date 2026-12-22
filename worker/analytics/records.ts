import type { PersonalRecord, PersonalRecordsResponse, RecordKind, Track, WorkoutWithTracks } from "../types";
import { MAX_WINDOW_SECONDS } from "../scrobble-plan";
import { rank } from "./rank";

/** One set in `workouts.exercises`. `kg` and `reps` are null if Hevy has no value. */
export interface WorkoutSet {
  /** "normal", "warmup", "dropset", or "failure". */
  type: string;
  kg: number | null;
  reps: number | null;
}

/** One exercise in `workouts.exercises`. `id` is the Hevy exercise template ID. */
export interface WorkoutExercise {
  id: string;
  title: string;
  sets: WorkoutSet[];
}

/** The best values of one exercise before the year (see `exercise_bests` in worker/db.ts). */
export interface ExerciseBest {
  weightKg: number | null;
  setVolume: number | null;
}

/** The number of top exercises that can have PRs. */
export const PR_EXERCISES = 5;
/** The maximum number of PRs in each list. */
export const PR_COUNT = 3;

const isWorking = (set: WorkoutSet) => set.type !== "warmup";

/** Returns the template IDs of the exercises with the most working sets, most first. With the same sets, the order of the IDs. */
export function topExercises(workouts: Iterable<WorkoutExercise[]>, count = PR_EXERCISES): string[] {
  const sets = new Map<string, number>();
  for (const exercises of workouts) {
    for (const e of exercises) {
      const working = e.sets.filter(isWorking).length;
      if (working > 0) sets.set(e.id, (sets.get(e.id) ?? 0) + working);
    }
  }
  return [...sets.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, count)
    .map(([id]) => id);
}

/** The value of one set for a kind of PR, or null if the set does not count. A set counts if it is a working set with a weight. */
function setValue(set: WorkoutSet, kind: RecordKind): number | null {
  if (!isWorking(set) || set.kg === null || set.kg <= 0) return null;
  if (kind === "heaviest") return set.kg;
  return set.reps !== null && set.reps > 0 ? set.kg * set.reps : null;
}

/** The best set of one exercise in one workout for a kind of PR, or null. */
function bestSet(exercises: WorkoutExercise[], id: string, kind: RecordKind): { set: WorkoutSet; value: number } | null {
  let best: { set: WorkoutSet; value: number } | null = null;
  for (const e of exercises) {
    if (e.id !== id) continue;
    for (const set of e.sets) {
      const value = setValue(set, kind);
      if (value !== null && (best === null || value > best.value)) best = { set, value };
    }
  }
  return best;
}

/**
 * The estimated time of an exercise in a workout, in Unix seconds: the middle of its sets.
 * Hevy does not record the time of a set. Thus, each set of the workout gets the same part of the workout window.
 */
export function exerciseTime(w: WorkoutWithTracks, exercises: WorkoutExercise[], id: string): number {
  const counts = exercises.map((e) => Math.max(1, e.sets.length));
  const index = exercises.findIndex((e) => e.id === id);
  const total = counts.reduce((a, b) => a + b, 0);
  const before = counts.slice(0, Math.max(0, index)).reduce((a, b) => a + b, 0);
  const end = Math.min(w.endTime, w.startTime + MAX_WINDOW_SECONDS);
  const part = total > 0 && index >= 0 ? (before + counts[index] / 2) / total : 0.5;
  return w.startTime + (end - w.startTime) * part;
}

/** The play that was playing at a time: the last play that started at or before the time, or else the first play. */
function playingAt(tracks: Track[], time: number): Track | undefined {
  const sorted = [...tracks].sort((a, b) => a.playedAt - b.playedAt);
  return sorted.filter((t) => t.playedAt <= time).at(-1) ?? sorted[0];
}

const songKey = (t: Track) => `${t.artist}\u0000${t.track}`;

/** The album art of each song in the workouts, from any play of the song that has album art. */
function songArt(workouts: readonly WorkoutWithTracks[]): Map<string, string> {
  const art = new Map<string, string>();
  for (const w of workouts) for (const t of w.tracks) if (t.imageUrl && !art.has(songKey(t))) art.set(songKey(t), t.imageUrl);
  return art;
}

/**
 * Returns the plays of the key with the most plays, and one play of that key.
 * If two or more keys have the most plays, the play of those keys that was playing at `time` decides.
 */
function mostPlayed(tracks: Track[], keyOf: (t: Track) => string, time: number): { plays: number; track: Track } | null {
  const groups = rank(tracks, keyOf, Number.MAX_SAFE_INTEGER);
  const top = groups[0];
  if (!top) return null;
  const tied = new Set(groups.filter((g) => g.plays === top.plays).map((g) => g.key));
  if (tied.size === 1) return { plays: top.plays, track: top.latest };
  const track = playingAt(tracks.filter((t) => tied.has(keyOf(t))), time) ?? top.latest;
  return { plays: top.plays, track };
}

/**
 * The song of a PR: the artist with the most plays in the workout, and the song of that artist with the most plays.
 * A tie, for example when each artist plays one time, goes to the song that was playing at the estimated time of the exercise.
 */
function soundtrack(tracks: Track[], time: number, art: ReadonlyMap<string, string>) {
  const artist = mostPlayed(tracks, (t) => t.artist.toLowerCase(), time);
  if (!artist) return null;
  const key = artist.track.artist.toLowerCase();
  const song = mostPlayed(
    tracks.filter((t) => t.artist.toLowerCase() === key),
    (t) => t.track.toLowerCase(),
    time,
  );
  const track = song?.track ?? artist.track;
  // One scrobble can have no album art when another scrobble of the same song has it.
  const imageUrl = track.imageUrl ?? art.get(songKey(track)) ?? null;
  return { artist: track.artist, artistPlays: artist.plays, track: track.track, imageUrl };
}

/**
 * Finds the PRs of one kind. A PR is a set that beats the best set of the exercise before it: the best before the year,
 * then each PR of the year. An exercise without a best before the year starts with its first set of the year.
 * Rules:
 * - Only the top exercises (by working sets) can have PRs.
 * - Only PRs in a workout with music count.
 * - The list has the largest PR gain of each exercise, the largest gain first, and a maximum of PR_COUNT entries.
 */
function recordsOf(
  kind: RecordKind,
  workouts: readonly WorkoutWithTracks[],
  exercises: ReadonlyMap<string, WorkoutExercise[]>,
  bests: ReadonlyMap<string, ExerciseBest>,
  pool: string[],
  art: ReadonlyMap<string, string>,
): PersonalRecord[] {
  const ordered = [...workouts].sort((a, b) => a.startTime - b.startTime);
  const records: PersonalRecord[] = [];
  for (const id of pool) {
    const before = bests.get(id);
    let best = (kind === "heaviest" ? before?.weightKg : before?.setVolume) ?? null;
    let top: PersonalRecord | null = null;
    for (const w of ordered) {
      const list = exercises.get(w.id);
      const found = list ? bestSet(list, id, kind) : null;
      if (!found) continue;
      if (best !== null && found.value > best) {
        const song = soundtrack(w.tracks, exerciseTime(w, list ?? [], id), art);
        const gain = (found.value - best) / best;
        if (song && (top === null || gain > top.gain)) {
          top = {
            kind,
            exercise: list?.find((e) => e.id === id)?.title ?? "",
            workoutTitle: w.title,
            workoutStart: w.startTime,
            weightKg: found.set.kg ?? 0,
            reps: found.set.reps,
            value: found.value,
            previous: best,
            gain,
            ...song,
            workoutPlays: w.tracks.length,
          };
        }
      }
      if (best === null || found.value > best) best = found.value;
    }
    if (top) records.push(top);
  }
  return records
    .sort((a, b) => b.gain - a.gain || b.workoutStart - a.workoutStart || (a.exercise < b.exercise ? -1 : 1))
    .slice(0, PR_COUNT);
}

/**
 * Calculates the heaviest PRs and the volume PRs of the year.
 * `exercises` has the exercises of each workout, by workout ID. `bests` has the bests before the year, by exercise template ID.
 */
export function computeRecords(
  workouts: readonly WorkoutWithTracks[],
  exercises: ReadonlyMap<string, WorkoutExercise[]>,
  bests: ReadonlyMap<string, ExerciseBest>,
): PersonalRecordsResponse {
  const pool = topExercises(exercises.values());
  const art = songArt(workouts);
  return {
    heaviest: recordsOf("heaviest", workouts, exercises, bests, pool, art),
    volume: recordsOf("volume", workouts, exercises, bests, pool, art),
  };
}
