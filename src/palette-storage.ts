// The choices of the user for the images: the palette and the layout of the workout images.
// The share screen and the workout screen share the palette.
import { DEFAULT_SESSION_LAYOUT, SESSION_LAYOUTS, type SessionLayout } from "../worker/share/options";
import { DEFAULT_PALETTE, findPalette, type SharePalette } from "../worker/share/palettes";

const PALETTE_KEY = "heavyRotation.palette";
const LAYOUT_KEY = "heavyRotation.sessionLayout";

/** Returns the palette that the user picked before, or the default palette. */
export function savedPalette(): SharePalette {
  try {
    return findPalette(localStorage.getItem(PALETTE_KEY) ?? "") ?? DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

export function savePalette(palette: SharePalette) {
  try {
    localStorage.setItem(PALETTE_KEY, palette.id);
  } catch {
    // The choice is only for this visit when storage is not available.
  }
}

/** Returns the layout of the workout images that the user picked before, or the default layout. */
export function savedLayout(): SessionLayout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    return SESSION_LAYOUTS.find((layout) => layout === saved) ?? DEFAULT_SESSION_LAYOUT;
  } catch {
    return DEFAULT_SESSION_LAYOUT;
  }
}

export function saveLayout(layout: SessionLayout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // The choice is only for this visit when storage is not available.
  }
}
