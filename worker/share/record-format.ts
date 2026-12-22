// The display values of a PR. The app and the share images both use these functions, so the numbers are the same.
// Hevy stores weights in kg. The app shows them in lb.

import type { PersonalRecord, RecordKind } from "../types";

const LB_PER_KG = 2.20462262;

/** Converts kg to lb, to the nearest 0.5 lb. Hevy stores a weight in lb as kg, so this gives the original value again. */
export const toLb = (kg: number) => Math.round(kg * LB_PER_KG * 2) / 2;

/** Formats a value in lb, for example "1,560 lb" or "72.5 lb". */
export const formatLb = (lb: number) => `${lb.toLocaleString("en-US", { maximumFractionDigits: 1 })} lb`;

/** The PR value in lb. "heaviest": the weight. "volume": the weight in lb × the reps. */
export const recordLb = (r: PersonalRecord) => (r.kind === "heaviest" ? toLb(r.weightKg) : toLb(r.weightKg) * (r.reps ?? 0));

/** The best value before the PR, in lb. */
export const previousLb = (r: PersonalRecord) => (r.kind === "heaviest" ? toLb(r.previous) : Math.round(r.previous * LB_PER_KG));

/** The gain over the best value before the PR, in lb. */
export const gainLb = (r: PersonalRecord) => recordLb(r) - previousLb(r);

/** The PR set, for example "130 lb × 12". */
export const setText = (r: PersonalRecord) => `${formatLb(toLb(r.weightKg))}${r.reps ? ` × ${r.reps}` : ""}`;

/** The date of the PR workout, for example "Apr 15". Without a time zone, the date is in the local time zone. */
export const recordDate = (r: PersonalRecord, timeZone?: string) =>
  new Date(r.workoutStart * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });

/** The exercise name without the equipment, for example "Bench Press" for "Bench Press (Barbell)". */
export const shortExercise = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "") || name;

/** The song of the PR, for example "Knocked Loose – Road 23". */
export const songText = (r: PersonalRecord) => `${r.artist} – ${r.track}`;

/** The name of each list of PRs. */
export const RECORD_TITLE: Record<RecordKind, string> = { heaviest: "Heaviest", volume: "Set volume" };
