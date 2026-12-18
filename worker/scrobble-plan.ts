import type { Scrobble } from "./lastfm";
import type { LastfmFit } from "./types";

/**
 * Pure functions that plan the Last.fm fetch. They do not call APIs or the database.
 *
 * One `user.getRecentTracks` call returns a maximum of 200 scrobbles for any time range.
 * Thus, the Worker puts workouts that are near in time into one range, and gets the scrobbles of all of them with one call.
 * The density of the listening of the user sets how many workouts go into one range.
 */

/** The start of the year that the app shows: 2026-01-01T00:00:00Z, in Unix seconds. */
export const YEAR_START = Date.UTC(2026, 0, 1) / 1000;
/** The maximum length of a workout window. A longer workout gets only the scrobbles of its first 4 hours. */
export const MAX_WINDOW_SECONDS = 4 * 60 * 60;
/** The maximum number of estimated scrobbles in one range. One page has 200, so this leaves space for errors. */
export const RANGE_TARGET_SCROBBLES = 150;
/** The maximum length of one range. */
export const MAX_RANGE_SECONDS = 14 * 24 * 60 * 60;
/** If a range has more pages than this, the estimate was wrong. The Worker then fetches each workout of the range alone. */
export const MAX_RANGE_PAGES = 5;
/** The maximum number of pages for the window of one workout. */
export const MAX_WINDOW_PAGES = 2;

export interface PlanWorkout {
  id: string;
  /** The window start, in Unix seconds. */
  start: number;
  /** The window end, in Unix seconds, after `clipWindow`. */
  end: number;
  /** True if the Worker fetched this window before. A refetch always gets its own range. */
  refetch: boolean;
}

export interface FetchRange {
  from: number;
  to: number;
  workouts: PlanWorkout[];
}

/** Returns the window of a workout. The window ends at the end time, or 4 hours after the start, whichever is first. */
export function clipWindow(start: number, end: number): { start: number; end: number } {
  return { start, end: Math.max(start, Math.min(end, start + MAX_WINDOW_SECONDS)) };
}

/** The listening density of a user, in scrobbles per second, from the number of scrobbles since the start of the year. */
export function densityFromTotal(yearTotal: number, now: number): number {
  const seconds = Math.max(1, now - YEAR_START);
  return Math.max(0, yearTotal) / seconds;
}

/**
 * The density for the next plan. Users often listen more on gym days than on other days.
 * Thus, after some ranges are fetched, the density in those ranges can be higher than the year density.
 * The function uses the higher value. `seen` is the number of scrobbles in the fetched ranges, and `span` is their total length.
 */
export function nextDensity(yearDensity: number, seen: number, span: number): number {
  if (span <= 0) return yearDensity;
  return Math.max(yearDensity, seen / span);
}

/** The estimated number of pages for a range. The minimum is 1. */
export function estimatePages(range: FetchRange, density: number): number {
  return Math.max(1, Math.ceil((density * (range.to - range.from + 1)) / 200));
}

/**
 * Puts the workouts into ranges.
 * - A refetch is always one range with one workout.
 * - The function adds the next workout to the open range while the estimated scrobbles in the range
 *   are RANGE_TARGET_SCROBBLES or fewer, and the range is MAX_RANGE_SECONDS or shorter.
 * - The ranges do not include the time between ranges.
 */
export function planRanges(workouts: PlanWorkout[], density: number): FetchRange[] {
  const sorted = [...workouts].sort((a, b) => a.start - b.start || a.end - b.end);
  const ranges: FetchRange[] = [];
  let open: FetchRange | null = null;

  for (const w of sorted) {
    if (w.refetch) {
      ranges.push({ from: w.start, to: w.end, workouts: [w] });
      continue;
    }
    if (open) {
      const to = Math.max(open.to, w.end);
      const span = to - open.from;
      if (span <= MAX_RANGE_SECONDS && density * span <= RANGE_TARGET_SCROBBLES) {
        open.to = to;
        open.workouts.push(w);
        continue;
      }
      ranges.push(open);
    }
    open = { from: w.start, to: w.end, workouts: [w] };
  }
  if (open) ranges.push(open);
  return ranges.sort((a, b) => a.from - b.from);
}

/**
 * Gives each workout the scrobbles in its window (both ends included).
 * If two windows overlap, a scrobble in both windows goes to both workouts.
 * The function discards scrobbles that are in no window.
 */
export function matchScrobbles(workouts: PlanWorkout[], scrobbles: Scrobble[]): Map<string, Scrobble[]> {
  const result = new Map<string, Scrobble[]>(workouts.map((w) => [w.id, []]));
  for (const s of scrobbles) {
    for (const w of workouts) {
      if (s.playedAt >= w.start && s.playedAt <= w.end) result.get(w.id)!.push(s);
    }
  }
  return result;
}

/**
 * Decides if the user fits the app.
 * - "no_scrobbles": the user has no scrobbles in the year.
 * - "no_gym_music": each sampled workout has no scrobbles. With no sampled workouts, the result is "ok".
 */
export function decideFit(yearTotal: number, sampleCounts: number[]): LastfmFit {
  if (yearTotal <= 0) return "no_scrobbles";
  if (sampleCounts.length > 0 && sampleCounts.every((n) => n === 0)) return "no_gym_music";
  return "ok";
}
