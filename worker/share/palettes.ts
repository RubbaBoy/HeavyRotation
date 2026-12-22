// The color palettes of the share images. The Worker draws the images with them, and the app shows them as swatches.
// Each palette sets the ground, the text, and the five plate colors together, so that each image stays readable.
// The plates keep their rank order: plate 1 is the 25 kg plate, plate 5 is the 5 kg plate.

export interface SharePlate {
  color: string;
  /** The text color on the plate. */
  ink: string;
}

export interface SharePalette {
  id: string;
  /** The name that the app shows under the swatch. */
  name: string;
  /** The background of the image. */
  ground: string;
  /** The main text color on the ground. */
  ink: string;
  /** The secondary text color on the ground, for labels and counts. */
  soft: string;
  /** The color of rules and empty bar tracks on the ground. */
  rule: string;
  /** The steel hub at the center of a plate stack. */
  hub: string;
  plates: readonly [SharePlate, SharePlate, SharePlate, SharePlate, SharePlate];
}

const RED = { color: "#d7263d", ink: "#ffffff" };
const BLUE = { color: "#1d4ed8", ink: "#ffffff" };
const YELLOW = { color: "#f2c200", ink: "#141414" };
const GREEN = { color: "#1c7f45", ink: "#ffffff" };
const WHITE = { color: "#ececea", ink: "#141414" };
const BLACK = { color: "#141414", ink: "#ececea" };

export const SHARE_PALETTES: readonly SharePalette[] = [
  {
    id: "concrete",
    name: "Concrete",
    ground: "#d8d5cf",
    ink: "#141414",
    soft: "#3d3b38",
    rule: "rgba(20, 20, 20, 0.16)",
    hub: "#bfc3c6",
    plates: [RED, BLUE, YELLOW, GREEN, WHITE],
  },
  {
    id: "rubber",
    name: "Rubber",
    ground: "#141414",
    ink: "#ececea",
    soft: "#b9b6b0",
    rule: "rgba(236, 236, 234, 0.18)",
    hub: "#bfc3c6",
    plates: [RED, BLUE, YELLOW, GREEN, WHITE],
  },
  {
    id: "chalk",
    name: "Chalk",
    ground: "#f6f5f2",
    ink: "#141414",
    soft: "#3d3b38",
    rule: "rgba(20, 20, 20, 0.14)",
    hub: "#bfc3c6",
    plates: [RED, BLUE, YELLOW, GREEN, { color: "#d8d5cf", ink: "#141414" }],
  },
  {
    id: "iron",
    name: "Cast iron",
    ground: "#d8d5cf",
    ink: "#141414",
    soft: "#3d3b38",
    rule: "rgba(20, 20, 20, 0.16)",
    hub: "#bfc3c6",
    plates: [
      BLACK,
      { color: "#3d3b38", ink: "#ffffff" },
      { color: "#6a6762", ink: "#ffffff" },
      { color: "#a9a59d", ink: "#141414" },
      WHITE,
    ],
  },
  {
    id: "red",
    name: "Red 25",
    ground: "#b81f33",
    ink: "#ffffff",
    soft: "#ffe1e5",
    rule: "rgba(255, 255, 255, 0.24)",
    hub: "#bfc3c6",
    plates: [BLACK, WHITE, YELLOW, BLUE, { color: "#f6c9cf", ink: "#141414" }],
  },
  {
    id: "blue",
    name: "Blue 20",
    ground: "#1d4ed8",
    ink: "#ffffff",
    soft: "#dbe4ff",
    rule: "rgba(255, 255, 255, 0.24)",
    hub: "#bfc3c6",
    plates: [RED, YELLOW, BLACK, WHITE, { color: "#93b0ff", ink: "#141414" }],
  },
  {
    id: "yellow",
    name: "Yellow 15",
    ground: "#f2c200",
    ink: "#141414",
    soft: "#3d3b38",
    rule: "rgba(20, 20, 20, 0.18)",
    hub: "#bfc3c6",
    plates: [RED, BLUE, BLACK, GREEN, WHITE],
  },
];

export const DEFAULT_PALETTE = SHARE_PALETTES[0];

/** Returns the palette with the ID, or null. */
export const findPalette = (id: string): SharePalette | null => SHARE_PALETTES.find((p) => p.id === id) ?? null;

/** The text color on the steel of a hub. The steel is the same in each palette. */
export const HUB_INK = "#141414";

/** The weight mark of each plate, in rank order. */
export const PLATE_KG = [25, 20, 15, 10, 5] as const;
