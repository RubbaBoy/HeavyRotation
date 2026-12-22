// A browser console switch for tap navigation in the deck.
// Type `heavyRotation.tap(false)` to stop taps from changing the card, and `heavyRotation.tap(true)` to allow them.
// The setting stays in localStorage, so it applies after a reload.

const KEY = "heavyRotation.tap";

declare global {
  interface Window {
    /** The browser console switches. Each switch takes true or false and returns a confirmation. */
    heavyRotation?: Record<string, (enabled: boolean) => string>;
  }
}

/** Returns true when a tap on the deck can change the card. */
export function tapEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

window.heavyRotation = {
  ...window.heavyRotation,
  tap(enabled: boolean) {
    if (enabled) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
    return enabled ? "Taps change the card." : "Taps do not change the card. Swipes, arrow keys and buttons still work.";
  },
};
