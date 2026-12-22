import type { SessionCard } from "../share/options";
import type { RankedItem, RankedSong, SessionDetail, SessionSummary, Track, WorkoutWithTracks } from "../types";
import { rank } from "./rank";
import type { WorkoutExercise, WorkoutSet } from "./records";

/**
 * The analytics of one workout, for the workout images.
 * The functions are pure, so they do not use D1 or the Workers runtime.
 */

/** The music and the training of one workout. */
export interface WorkoutSession {
  id: string;
  title: string;
  /** The start time, in Unix seconds. */
  startTime: number;
  /** The end time, in Unix seconds. */
  endTime: number;
  /** The length of the workout, in minutes. */
  minutes: number;
  /** The number of plays in the workout. */
  plays: number;
  /** The number of different artists. */
  artists: number;
  /** The top 5 genres, by plays. Plays of artists with no genre do not count. */
  topGenres: RankedItem[];
  /** All artists, by plays. */
  topArtists: RankedItem[];
  /** The songs with 2 or more plays, by plays. */
  repeats: RankedSong[];
  /** The plays, in the order of the scrobble times. */
  tracks: Track[];
  /** The number of working sets. */
  sets: number;
  /** The sum of weight × reps of the working sets, in kg. */
  volumeKg: number;
}

const isWorking = (set: WorkoutSet) => set.type !== "warmup";

/**
 * The cards that a session can show. A session with no plays has no cards.
 * The "repeat" card needs a song with 2 or more plays. The "covers" card needs a song with album art.
 */
export function sessionCards(s: WorkoutSession): SessionCard[] {
  if (s.plays === 0) return [];
  const cards: SessionCard[] = ["session", "lineup", "setlist"];
  if (s.repeats.length > 0) cards.push("repeat");
  if (s.tracks.some((t) => t.imageUrl)) cards.push("covers");
  return cards;
}

/** The summary of a session, without the Hevy image state. The route adds that state from the cache. */
export const toSummary = (s: WorkoutSession): Omit<SessionSummary, "hevyMedia" | "hevyMaxMedia" | "hevySent"> => ({
  id: s.id,
  title: s.title,
  startTime: s.startTime,
  minutes: s.minutes,
  plays: s.plays,
  cards: sessionCards(s),
});

/** The maximum number of names and of songs in a session detail. */
const DETAIL_ITEMS = 20;

export const toDetail = (s: WorkoutSession): SessionDetail => ({
  id: s.id,
  topGenre: s.topGenres[0]?.name ?? null,
  artistCount: s.artists,
  artists: s.topArtists.slice(0, DETAIL_ITEMS).map((a) => a.name),
  songs: s.tracks.slice(0, DETAIL_ITEMS).map((t) => `${t.artist} – ${t.track}`),
  repeat: s.repeats[0] ? { name: s.repeats[0].name, artist: s.repeats[0].artist, plays: s.repeats[0].plays } : null,
});

/** Calculates the session of one workout. `exercises` is the exercise list of the workout, in workout order. */
export function computeSession(w: WorkoutWithTracks, exercises: WorkoutExercise[]): WorkoutSession {
  const tracks = [...w.tracks].sort((a, b) => a.playedAt - b.playedAt);
  const all = Number.MAX_SAFE_INTEGER;
  const topArtists: RankedItem[] = rank(tracks, (p) => p.artist.toLowerCase(), all).map((g) => ({
    name: g.latest.artist,
    plays: g.plays,
    lastPlayedAt: g.latest.playedAt,
  }));
  const repeats: RankedSong[] = rank(tracks, (p) => `${p.artist.toLowerCase()}\u0000${p.track.toLowerCase()}`, all)
    .filter((g) => g.plays >= 2)
    .map((g) => ({
      name: g.latest.track,
      plays: g.plays,
      lastPlayedAt: g.latest.playedAt,
      artist: g.latest.artist,
      imageUrl: tracks.find((t) => t.artist === g.latest.artist && t.track === g.latest.track && t.imageUrl)?.imageUrl ?? null,
      genre: g.latest.genre,
    }));
  const working = exercises.flatMap((e) => e.sets.filter(isWorking));
  return {
    id: w.id,
    title: w.title.trim(),
    startTime: w.startTime,
    endTime: w.endTime,
    minutes: Math.max(1, Math.round((w.endTime - w.startTime) / 60)),
    plays: tracks.length,
    artists: topArtists.length,
    topGenres: rank(tracks, (p) => p.genre, 5).map((g) => ({ name: g.key, plays: g.plays, lastPlayedAt: g.latest.playedAt })),
    topArtists,
    repeats,
    tracks,
    sets: working.length,
    volumeKg: working.reduce((sum, s) => sum + (s.kg ?? 0) * (s.reps ?? 0), 0),
  };
}
