import type { RankedItem, RankedSong, StatsResponse, WorkoutWithTracks } from "../types";
import { rank, type Play } from "./rank";

/**
 * The analytics of the Wrapped. The functions calculate values from the cached workouts of a user.
 * They are pure, so they do not use D1 or the Workers runtime.
 */

/** The number of entries in each top list. */
export const TOP_COUNT = 5;

/** Returns the plays of all workouts. A scrobble in two workouts with overlapping windows counts one time. */
export function collectPlays(workouts: readonly WorkoutWithTracks[]): Play[] {
  const plays = new Map<string, Play>();
  for (const w of workouts) {
    for (const t of w.tracks) {
      const key = `${t.playedAt}\u0000${t.artist}\u0000${t.track}`;
      if (!plays.has(key)) plays.set(key, { ...t });
    }
  }
  return [...plays.values()];
}

/** Calculates the totals and the top genres, artists, and songs. */
export function computeStats(workouts: readonly WorkoutWithTracks[]): StatsResponse {
  const plays = collectPlays(workouts);

  const topSongs: RankedSong[] = rank(plays, (p) => `${p.artist.toLowerCase()}\u0000${p.track.toLowerCase()}`, TOP_COUNT).map(
    (g) => ({
      name: g.latest.track,
      plays: g.plays,
      lastPlayedAt: g.latest.playedAt,
      artist: g.latest.artist,
      imageUrl: g.latest.imageUrl,
      genre: g.latest.genre,
    }),
  );
  const topArtists: RankedItem[] = rank(plays, (p) => p.artist.toLowerCase(), TOP_COUNT).map((g) => ({
    name: g.latest.artist,
    plays: g.plays,
    lastPlayedAt: g.latest.playedAt,
  }));
  const topGenres: RankedItem[] = rank(plays, (p) => p.genre, TOP_COUNT).map((g) => ({
    name: g.key,
    plays: g.plays,
    lastPlayedAt: g.latest.playedAt,
  }));

  return {
    totals: { plays: plays.length, workoutsWithMusic: workouts.filter((w) => w.tracks.length > 0).length },
    topGenres,
    topArtists,
    topSongs,
  };
}
