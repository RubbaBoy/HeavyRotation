import type { RankedItem, WorkoutArtists, WorkoutWithTracks } from "../types";
import { collectPlays, TOP_COUNT } from "./index";
import { rank } from "./rank";

/**
 * Groups the workouts by title and calculates the top artists of each group.
 * Groups with no plays are not in the result. See `WorkoutArtistsResponse` for the order.
 */
export function computeWorkoutArtists(workouts: readonly WorkoutWithTracks[]): WorkoutArtists[] {
  const groups = new Map<string, WorkoutWithTracks[]>();
  for (const w of workouts) {
    const key = w.title.trim().toLowerCase();
    const group = groups.get(key);
    if (group) group.push(w);
    else groups.set(key, [w]);
  }

  const result: (WorkoutArtists & { key: string })[] = [];
  for (const [key, group] of groups) {
    const plays = collectPlays(group);
    if (plays.length === 0) continue;
    const latest = group.reduce((a, b) => (b.startTime > a.startTime ? b : a));
    const topArtists: RankedItem[] = rank(plays, (p) => p.artist.toLowerCase(), TOP_COUNT).map((g) => ({
      name: g.latest.artist,
      plays: g.plays,
      lastPlayedAt: g.latest.playedAt,
    }));
    result.push({
      key,
      title: latest.title.trim(),
      workouts: group.length,
      workoutsWithMusic: group.filter((w) => w.tracks.length > 0).length,
      plays: plays.length,
      lastWorkoutAt: latest.startTime,
      topArtists,
    });
  }

  return result
    .sort(
      (a, b) =>
        b.workouts - a.workouts ||
        b.lastWorkoutAt - a.lastWorkoutAt ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    )
    .map(({ key: _key, ...rest }) => rest);
}
