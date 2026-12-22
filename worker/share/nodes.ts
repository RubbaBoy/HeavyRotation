// A small element builder for Satori, and text measurement with the width table.
// The Worker has no JSX, so the share templates build Satori elements with h().

import { ADVANCE, FALLBACK_ADVANCE, type FontName } from "./metrics";

export type Style = Record<string, string | number>;
export type Child = Node | string | number | null | undefined | false;
export interface Node {
  type: string;
  props: { style?: Style; children?: Child[]; [name: string]: unknown };
}

/**
 * Makes one element. A div gets `display: flex` when the style does not set `display`, because Satori needs it.
 * Other props (for example `src` or `width`) go in `attrs`.
 */
export function h(type: string, style: Style = {}, children: Child[] = [], attrs: Record<string, unknown> = {}): Node {
  const fullStyle = type === "div" && style.display === undefined ? { display: "flex", ...style } : style;
  return { type, props: { ...attrs, style: fullStyle, children: children.filter((c) => c !== null && c !== undefined && c !== false) } };
}

/** The font of each text style. The names match the fonts that render.ts gives to Satori. */
export const FONT: Record<FontName, Style> = {
  display: { fontFamily: "Archivo Display", fontWeight: 900 },
  stamp: { fontFamily: "Archivo Stamp", fontWeight: 800 },
  body: { fontFamily: "Archivo", fontWeight: 500 },
  "body-bold": { fontFamily: "Archivo", fontWeight: 700 },
};

/** The characters of the fallback fonts that are 1 em wide: Chinese, Japanese, and Korean characters, full-width forms, and emoji. */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;

/** The width of the text in em, with letter spacing in em between the characters. */
export function measure(text: string, font: FontName, tracking = 0): number {
  const table = ADVANCE[font];
  let width = 0;
  for (const ch of text) width += table[ch] ?? (WIDE.test(ch) ? 1 : FALLBACK_ADVANCE[font]);
  return width + tracking * Math.max(0, [...text].length - 1);
}

export interface Fitted {
  size: number;
  lines: string[];
}

/**
 * Finds the font size and the lines for a heading.
 * The text stays on one line when it fits at `min` or larger. Else it goes on two lines that are as equal as possible.
 * With two lines, the size can go below `min` until the longer line fits.
 */
export function fitLines(text: string, font: FontName, width: number, max: number, min: number, tracking = 0): Fitted {
  const one = width / measure(text, font, tracking);
  if (one >= min) return { size: Math.min(max, one), lines: [text] };

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return { size: Math.min(max, one), lines: [text] };
  let best: Fitted = { size: 0, lines: [text] };
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const size = Math.min(max, ...lines.map((l) => width / measure(l, font, tracking)));
    if (size > best.size) best = { size, lines };
  }
  return best;
}

/** Shortens the text with an ellipsis until it fits the width at the size. */
export function clip(text: string, font: FontName, size: number, width: number, tracking = 0): string {
  if (measure(text, font, tracking) * size <= width) return text;
  const chars = [...text];
  while (chars.length > 1 && measure(`${chars.join("").trimEnd()}…`, font, tracking) * size > width) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, word: string) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;
