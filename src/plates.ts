/**
 * The plate system. Rank sets the plate: rank 1 is the red 25 kg plate, rank 5 is the white 5 kg plate.
 * The colours follow the colour code of competition bumper plates.
 */
export interface PlateStyle {
  /** The CSS custom property of the plate colour. */
  color: string;
  /** The CSS custom property of the text colour on the plate. */
  ink: string;
  name: string;
  kg: number;
}

export const PLATES: readonly PlateStyle[] = [
  { color: "var(--plate-red)", ink: "var(--on-red)", name: "Red", kg: 25 },
  { color: "var(--plate-blue)", ink: "var(--on-blue)", name: "Blue", kg: 20 },
  { color: "var(--plate-yellow)", ink: "var(--on-yellow)", name: "Yellow", kg: 15 },
  { color: "var(--plate-green)", ink: "var(--on-green)", name: "Green", kg: 10 },
  { color: "var(--plate-white)", ink: "var(--on-white)", name: "White", kg: 5 },
];

/** Returns the plate for a zero-based rank. Ranks after the last plate use the last plate. */
export const plateFor = (rank: number): PlateStyle => PLATES[Math.min(rank, PLATES.length - 1)];

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/** The year of the Wrapped: the current calendar year, read one time when the app loads. */
export const YEAR = new Date().getFullYear();
