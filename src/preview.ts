// Sample data for design previews in development only. Open the app with `?preview=deck`, `?preview=sync`, or `?preview=session`.
import type { GenreTrendResponse, PersonalRecord, PersonalRecordsResponse, SessionCard, SessionDetail, SessionLayout, SessionHevyImageResponse, SessionHevyStateResponse, SessionsResponse, StatsResponse, SyncSnapshot, WorkoutArtists } from "./api";
import { DEFAULT_PALETTE, findPalette } from "../worker/share/palettes";

/** A generated square picture that stands in for album art in the preview. */
const SAMPLE_ART =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#1d4ed8"/><circle cx="30" cy="70" r="42" fill="#f2c200"/><rect x="52" y="8" width="40" height="40" fill="#d7263d"/></svg>',
  );

export const SAMPLE_STATS: StatsResponse = {
  totals: { plays: 3480, workoutsWithMusic: 214 },
  topGenres: [
    { name: "metal", plays: 1120, lastPlayedAt: 0 },
    { name: "hip-hop", plays: 860, lastPlayedAt: 0 },
    { name: "punk", plays: 512, lastPlayedAt: 0 },
    { name: "house", plays: 298, lastPlayedAt: 0 },
    { name: "synthwave", plays: 141, lastPlayedAt: 0 },
  ],
  topArtists: [
    { name: "Sample Artist One", plays: 212, lastPlayedAt: 0 },
    { name: "The Second Sample", plays: 174, lastPlayedAt: 0 },
    { name: "Third Example Band", plays: 133, lastPlayedAt: 0 },
    { name: "Fourth", plays: 98, lastPlayedAt: 0 },
    { name: "A Fifth Sample Act With A Long Name", plays: 76, lastPlayedAt: 0 },
  ],
  topSongs: [
    { name: "Sample Song Title", artist: "Sample Artist One", plays: 41, lastPlayedAt: 0, imageUrl: SAMPLE_ART, genre: "metal" },
    { name: "Second Sample Song", artist: "The Second Sample", plays: 37, lastPlayedAt: 0, imageUrl: null, genre: "hip-hop" },
    { name: "Third", artist: "Third Example Band", plays: 30, lastPlayedAt: 0, imageUrl: null, genre: "punk" },
    { name: "Fourth Sample Track", artist: "Fourth", plays: 22, lastPlayedAt: 0, imageUrl: null, genre: "house" },
    { name: "Fifth", artist: "Sample Artist One", plays: 19, lastPlayedAt: 0, imageUrl: null, genre: "metal" },
  ],
};

export const SAMPLE_SNAPSHOT: SyncSnapshot = {
  status: "running",
  phase: "music",
  done: 86,
  total: 214,
  wait: null,
  fit: "ok",
  hevyIncomplete: false,
  error: null,
};

/** Returns the preview that the URL asks for. In a production build, returns null. */
export function previewMode(): "deck" | "sync" | "session" | null {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(window.location.search).get("preview");
  return value === "deck" || value === "sync" || value === "session" ? value : null;
}

/** Sample workouts for the workout screen. One workout has a repeated song, and one workout has no songs. */
export const SAMPLE_SESSIONS: SessionsResponse = {
  canLoadOlder: true,
  workouts: [
    { id: "sample-1", title: "Pull Day", startTime: Date.UTC(2026, 11, 22, 17) / 1000, minutes: 45, plays: 12, cards: ["session", "lineup", "setlist", "covers"], hevyMedia: 1, hevyMaxMedia: 3, hevySent: ["lineup"] },
    { id: "sample-2", title: "Push Day", startTime: Date.UTC(2026, 11, 21, 18) / 1000, minutes: 52, plays: 14, cards: ["session", "lineup", "setlist", "repeat", "covers"], hevyMedia: 0, hevyMaxMedia: 3, hevySent: [] },
    { id: "sample-3", title: "Legs (the long one)", startTime: Date.UTC(2026, 11, 19, 17) / 1000, minutes: 71, plays: 0, cards: [], hevyMedia: 0, hevyMaxMedia: 3, hevySent: [] },
    { id: "sample-4", title: "Upper Body Hypertrophy and Accessories", startTime: Date.UTC(2026, 11, 17, 17) / 1000, minutes: 64, plays: 21, cards: ["session", "lineup", "setlist", "covers"], hevyMedia: 0, hevyMaxMedia: 3, hevySent: [] },
    { id: "sample-5", title: "Pull Day", startTime: Date.UTC(2026, 11, 15, 17) / 1000, minutes: 40, plays: 1, cards: ["session", "lineup", "setlist"], hevyMedia: 0, hevyMaxMedia: 3, hevySent: [] },
    { id: "sample-6", title: "Push Day", startTime: Date.UTC(2026, 10, 28, 17) / 1000, minutes: 55, plays: 16, cards: ["session", "lineup", "setlist", "covers"], hevyMedia: 0, hevyMaxMedia: 3, hevySent: [] },
  ],
};

/** A sample image for the workout screen: a square in the palette ground with the name of the card. */
export function sampleSessionImage(_id: string, card: SessionCard, paletteId: string, layout: SessionLayout): Promise<Blob> {
  const palette = findPalette(paletteId) ?? DEFAULT_PALETTE;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="${palette.ground}"/>` +
    `<text x="72" y="560" font-family="Archivo, sans-serif" font-weight="900" font-size="120" fill="${palette.ink}">SAMPLE ${card.toUpperCase()}</text>` +
    `<text x="72" y="640" font-family="Archivo, sans-serif" font-weight="700" font-size="48" fill="${palette.ink}">${layout.toUpperCase()} LAYOUT</text></svg>`;
  return Promise.resolve(new Blob([svg], { type: "image/svg+xml" }));
}

export function sampleSessionDetail(id: string): Promise<SessionDetail> {
  return Promise.resolve({
    id,
    topGenre: "Metal",
    artistCount: 3,
    artists: ["Sample Artist One", "The Second Sample", "Third Example Band"],
    songs: ["Sample Artist One – Sample Song Title", "The Second Sample – Second Sample Song"],
    repeat: id === "sample-2" ? { name: "Sample Song Title", artist: "Sample Artist One", plays: 3 } : null,
  });
}

/** A sample answer of Hevy for the workout screen. The third image fills the workout. */
let sampleMedia = 0;
export function sampleAddToHevy(): Promise<SessionHevyImageResponse> {
  sampleMedia = Math.min(3, sampleMedia + 1);
  return new Promise((resolve) => setTimeout(() => resolve({ media: sampleMedia, maxMedia: 3 }), 600));
}

/** A sample state of a workout in Hevy for the workout screen. */
export function sampleHevyState(id: string): Promise<SessionHevyStateResponse> {
  const workout = SAMPLE_SESSIONS.workouts.find((w) => w.id === id);
  return Promise.resolve({ media: Math.max(sampleMedia, workout?.hevyMedia ?? 0), maxMedia: 3, sent: workout?.hevySent ?? [] });
}

/** For the deck preview: the zero-based card that `?card=` asks for. */
export function previewCard(): number {
  if (!import.meta.env.DEV) return 0;
  return Math.max(0, Number(new URLSearchParams(window.location.search).get("card")) || 0);
}

export const SAMPLE_WORKOUT_ARTISTS: WorkoutArtists[] = [
  {
    title: "Push Day",
    workouts: 64,
    workoutsWithMusic: 61,
    plays: 1104,
    lastWorkoutAt: 0,
    topArtists: [
      { name: "Sample Artist One", plays: 88, lastPlayedAt: 0 },
      { name: "The Second Sample", plays: 61, lastPlayedAt: 0 },
      { name: "Third Example Band", plays: 47, lastPlayedAt: 0 },
      { name: "Fourth", plays: 30, lastPlayedAt: 0 },
      { name: "A Fifth Sample Act", plays: 22, lastPlayedAt: 0 },
    ],
  },
  {
    title: "Pull Day",
    workouts: 58,
    workoutsWithMusic: 55,
    plays: 961,
    lastWorkoutAt: 0,
    topArtists: [
      { name: "The Second Sample", plays: 70, lastPlayedAt: 0 },
      { name: "Sample Artist One", plays: 52, lastPlayedAt: 0 },
      { name: "Fourth", plays: 33, lastPlayedAt: 0 },
    ],
  },
  {
    title: "Legs (the long one)",
    workouts: 41,
    workoutsWithMusic: 40,
    plays: 840,
    lastWorkoutAt: 0,
    topArtists: [{ name: "Third Example Band", plays: 95, lastPlayedAt: 0 }],
  },
];

/** Twelve months of sample plays for the five sample genres. */
export const SAMPLE_TREND: GenreTrendResponse = {
  bucket: "month",
  genres: SAMPLE_STATS.topGenres.map((g) => g.name),
  points: [
    [60, 40, 30, 10, 5, 12, 6],
    [72, 38, 26, 14, 8, 10, 4],
    [110, 52, 40, 18, 6, 14, 8],
    [130, 60, 44, 22, 10, 18, 6],
    [96, 84, 38, 30, 12, 16, 5],
    [70, 110, 36, 34, 14, 20, 9],
    [64, 120, 30, 40, 16, 18, 7],
    [88, 96, 42, 36, 18, 12, 6],
    [120, 70, 56, 28, 14, 16, 4],
    [140, 66, 60, 24, 12, 10, 6],
    [112, 64, 58, 26, 14, 14, 3],
    [68, 40, 52, 16, 12, 8, 2],
  ].map(([a, b, c, d, e, other, unknown], i) => ({
    start: Date.UTC(2026, i, 1) / 1000,
    end: Date.UTC(2026, i + 1, 1) / 1000,
    counts: [a, b, c, d, e],
    other,
    unknown,
    total: a + b + c + d + e + other + unknown,
  })),
};

const sampleRecord = (r: Partial<PersonalRecord> & Pick<PersonalRecord, "kind" | "exercise" | "weightKg" | "value" | "previous">): PersonalRecord => ({
  workoutTitle: "Push Day",
  workoutStart: Date.UTC(2026, 3, 15, 18) / 1000,
  reps: 5,
  gain: (r.value - r.previous) / r.previous,
  artist: "Sample Artist One",
  artistPlays: 6,
  workoutPlays: 14,
  track: "Sample Song Title",
  imageUrl: SAMPLE_ART,
  ...r,
});

export const SAMPLE_RECORDS: PersonalRecordsResponse = {
  heaviest: [
    sampleRecord({ kind: "heaviest", exercise: "Bench Press (Barbell)", weightKg: 102.06, value: 102.06, previous: 92.99 }),
    sampleRecord({ kind: "heaviest", exercise: "Seated Incline Curl (Dumbbell)", weightKg: 31.75, value: 31.75, previous: 29.48, workoutTitle: "Pull Day", artist: "The Second Sample", track: "Second Sample Song", imageUrl: null }),
    sampleRecord({ kind: "heaviest", exercise: "Overhead Triceps Extension (Cable)", weightKg: 58.97, value: 58.97, previous: 54.43, artist: "A Fifth Sample Act With A Long Name", track: "Fifth" }),
  ],
  volume: [
    sampleRecord({ kind: "volume", exercise: "Overhead Triceps Extension (Cable)", weightKg: 58.97, reps: 12, value: 707.6, previous: 598.7 }),
    sampleRecord({ kind: "volume", exercise: "Lat Pulldown (Cable)", weightKg: 72.57, reps: 10, value: 725.7, previous: 653.2, workoutTitle: "Pull Day", artist: "Third Example Band", track: "Third", imageUrl: null }),
  ],
};
