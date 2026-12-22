// The client routes. The URL holds the screen, the card of the deck, and the workout of the workout screen.
// Thus, a page load shows the same view again.
import { YEAR } from "./plates";

export type Route =
  | { name: "home" }
  /** The deck. `card` is the slug of the card, and null is the first card. `share` is true while the share sheet is open. */
  | { name: "year"; card: string | null; share: boolean }
  /** The workout screen. `slug` is the slug of the workout, and null is the default workout. */
  | { name: "workouts"; slug: string | null };

/** The path segment of the share sheet. A card cannot have this slug. */
const SHARE = "share";

/** Reads the route from the path of the page. An unknown path gives the home route. */
export function readRoute(): Route {
  let parts: string[];
  try {
    parts = window.location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: "home" };
  }
  if (parts[0] === String(YEAR)) {
    const card = parts[1] ?? null;
    return card === SHARE ? { name: "year", card: null, share: true } : { name: "year", card, share: false };
  }
  if (parts[0] === "workouts") return { name: "workouts", slug: parts[1] ?? null };
  return { name: "home" };
}

function pathOf(route: Route): string {
  if (route.name === "home") return "/";
  if (route.name === "workouts") return route.slug ? `/workouts/${encodeURIComponent(route.slug)}` : "/workouts";
  if (route.share) return `/${YEAR}/${SHARE}`;
  return route.card ? `/${YEAR}/${encodeURIComponent(route.card)}` : `/${YEAR}`;
}

/** Puts the route in the URL. "push" adds a history entry, and "replace" changes the current entry. The query string stays. */
export function writeRoute(route: Route, mode: "push" | "replace") {
  const path = pathOf(route);
  if (path === window.location.pathname) return;
  const url = path + window.location.search;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

/**
 * Gives the slug of each card of the deck, in the order of the IDs.
 * A slug has lower-case letters and digits, with "-" between the words. Each slug is unique.
 */
export function cardSlugs(ids: string[]): string[] {
  const used = new Set([SHARE]);
  return ids.map((id) => {
    const base = id.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "card";
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return slug;
  });
}

interface Workout {
  id: string;
  /** The start time in Unix seconds. */
  startTime: number;
  plays: number;
}

/** Without a choice, the workout screen shows the most recent workout with music. */
export function shownWorkout<W extends Workout>(workouts: W[], selectedId: string | null): W | undefined {
  return workouts.find((w) => w.id === selectedId) ?? workouts.find((w) => w.plays > 0) ?? workouts[0];
}

/**
 * Gives the slug of each workout, by workout ID. The slug is the local date of the workout, for example "2026-12-20".
 * The next workouts on the same date get a number: "2026-12-20-2".
 */
export function workoutSlugs(workouts: Workout[]): Map<string, string> {
  const slugs = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const w of workouts.toSorted((a, b) => a.startTime - b.startTime)) {
    const d = new Date(w.startTime * 1000);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const n = (counts.get(date) ?? 0) + 1;
    counts.set(date, n);
    slugs.set(w.id, n === 1 ? date : `${date}-${n}`);
  }
  return slugs;
}

/** Finds the ID of the workout with the slug. Returns null if no workout has the slug. */
export function workoutFromSlug(workouts: Workout[], slug: string | null): string | null {
  if (!slug) return null;
  for (const [id, s] of workoutSlugs(workouts)) if (s === slug) return id;
  return null;
}
