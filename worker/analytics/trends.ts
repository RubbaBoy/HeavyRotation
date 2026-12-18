import type { GenreTrendPoint, GenreTrendResponse, TrendBucket, WorkoutWithTracks } from "../types";
import { collectPlays } from "./index";
import { rank } from "./rank";

export interface GenreTrendOptions {
  bucket: TrendBucket;
  /** The number of top genres in the series. The function ignores it when `genres` is set. */
  top: number;
  /** The genres of the series. The function compares the names without case. */
  genres?: readonly string[];
  /** The start of the first bucket is the start of the bucket that contains this time, in Unix seconds. */
  from: number;
  /** The last bucket is the bucket that contains this time, in Unix seconds. */
  now: number;
}

const DAY = 86_400;

/** Returns the start of the bucket that contains `t`, in Unix seconds (UTC). */
function bucketStart(bucket: TrendBucket, t: number): number {
  const d = new Date(t * 1000);
  if (bucket === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  // getUTCDay: 0 is Sunday. A week starts on Monday.
  return day - ((d.getUTCDay() + 6) % 7) * DAY;
}

/** Returns the start of the bucket after the bucket that starts at `start`. */
function nextBucket(bucket: TrendBucket, start: number): number {
  if (bucket === "week") return start + 7 * DAY;
  const d = new Date(start * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
}

/** Calculates the plays of each genre in each week or month. */
export function computeGenreTrend(workouts: readonly WorkoutWithTracks[], options: GenreTrendOptions): GenreTrendResponse {
  const { bucket, from, now } = options;
  const plays = collectPlays(workouts).filter((p) => p.playedAt >= from && p.playedAt <= now);

  // The genres of the series, with the spelling of the data.
  const ranked = rank(plays, (p) => p.genre, Number.MAX_SAFE_INTEGER);
  let genres: string[];
  if (options.genres) {
    const known = new Map(ranked.map((g) => [g.key.toLowerCase(), g.key]));
    genres = [];
    for (const name of options.genres) {
      const genre = known.get(name.trim().toLowerCase()) ?? name.trim();
      if (!genres.includes(genre)) genres.push(genre);
    }
  } else {
    genres = ranked.slice(0, options.top).map((g) => g.key);
  }
  const index = new Map(genres.map((g, i) => [g, i]));

  const points: GenreTrendPoint[] = [];
  const last = bucketStart(bucket, now);
  for (let start = bucketStart(bucket, from); start <= last; start = nextBucket(bucket, start)) {
    points.push({ start, end: nextBucket(bucket, start), total: 0, counts: genres.map(() => 0), other: 0, unknown: 0 });
  }

  for (const p of plays) {
    const s = bucketStart(bucket, p.playedAt);
    const point = points.find((pt) => pt.start === s);
    if (!point) continue;
    point.total++;
    if (p.genre === null) point.unknown++;
    else {
      const i = index.get(p.genre);
      if (i === undefined) point.other++;
      else point.counts[i]++;
    }
  }

  return { bucket, genres, points };
}
