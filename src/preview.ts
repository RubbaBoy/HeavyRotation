// Sample data for design previews in development only. Open the app with `?preview=deck` or `?preview=sync`.
import type { StatsResponse, SyncSnapshot } from "./api";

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
    { name: "Sample Song Title", artist: "Sample Artist One", plays: 41, lastPlayedAt: 0, imageUrl: null, genre: "metal" },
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
export function previewMode(): "deck" | "sync" | null {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(window.location.search).get("preview");
  return value === "deck" || value === "sync" ? value : null;
}

/** For the deck preview: the zero-based card that `?card=` asks for. */
export function previewCard(): number {
  if (!import.meta.env.DEV) return 0;
  return Math.max(0, Number(new URLSearchParams(window.location.search).get("card")) || 0);
}
