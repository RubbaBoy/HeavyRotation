// The drawing parts of the share images. They follow the plate drawings of the app (src/components/PlateStack.tsx).
// Satori does not put text on a curve. Thus, each rim character is a separate element that turns around the center.

import { FONT, clip, formatCount, h, measure, type Child, type Node } from "./nodes";
import { HUB_INK, PLATE_KG, type SharePalette } from "./palettes";

/** The geometry of a stack in a 200 × 200 box, the same as PlateStack in the app. */
const HUB_R = 38;
const RIM_R = 91;
/** The rim font size and letter spacing, in box units and em. */
const RIM_SIZE = 8.2;
const RIM_TRACKING = 0.18;
const EDGE = "rgba(0, 0, 0, 0.28)";
const GROOVE = "rgba(0, 0, 0, 0.14)";
/** The space around the stack picture for its shadow, in box units. */
const PAD = 14;

const svgImage = (svg: string, width: number, height: number, style: Record<string, string | number> = {}) =>
  h("img", { width, height, ...style }, [], { src: `data:image/svg+xml;base64,${btoa(svg)}`, width, height });

/** A line of text in one of the share fonts. */
export const text = (
  value: string,
  font: keyof typeof FONT,
  size: number,
  color: string,
  extra: Record<string, string | number> = {},
  tracking = 0,
) => h("div", { ...FONT[font], fontSize: size, color, lineHeight: 1, whiteSpace: "nowrap", letterSpacing: size * tracking, ...extra }, [value]);

export type Hub =
  | { kind: "count"; value: string; label: string }
  | { kind: "art"; src: string }
  | { kind: "empty" };

interface StackOptions {
  size: number;
  count: number;
  palette: SharePalette;
  rimText?: string;
  hub: Hub;
}

/** A face-on stack of plates with a stamped weight on each plate, rim text on the largest plate, and a hub. */
export function plateStack({ size, count, palette, rimText, hub }: StackOptions): Node {
  const n = Math.max(1, Math.min(count, 5));
  const step = (100 - HUB_R - 2) / n;
  const radii = Array.from({ length: n }, (_, i) => 100 - i * step);
  const scale = size / 200;
  const box = 200 + PAD * 2;

  const circles = radii
    .map((r, i) => {
      const plate = palette.plates[i];
      return `<circle cx="100" cy="100" r="${r}" fill="${plate.color}" stroke="${EDGE}" stroke-width="1.2"/><circle cx="100" cy="100" r="${r - 2.2}" fill="none" stroke="${GROOVE}" stroke-width="0.8"/>`;
    })
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${box} ${box}">` +
    `<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#000" flood-opacity="0.22"/></filter></defs>` +
    `<g filter="url(#s)">${circles}</g>` +
    `<circle cx="100" cy="100" r="${HUB_R}" fill="${palette.hub}" stroke="${EDGE}" stroke-width="1"/>` +
    `<circle cx="100" cy="100" r="${HUB_R - 3}" fill="none" stroke="${GROOVE}" stroke-width="0.6"/>` +
    `</svg>`;

  const layers: Child[] = [svgImage(svg, box * scale, box * scale, { position: "absolute", left: -PAD * scale, top: -PAD * scale })];

  // The weight stamps. Each plate turns its stamp to a different angle, as in the app.
  radii.forEach((r, i) => {
    if ((rimText && i === 0) || step < 11) return;
    const mid = r - step / 2;
    const fontSize = Math.min(10, step * 0.8) * scale;
    layers.push(onCircle(size, -90 + i * 67, mid * scale, `${PLATE_KG[i]} KG`, "stamp", fontSize, palette.plates[i].ink, 0.08));
  });

  if (rimText) layers.push(...rim(rimText, size, palette.plates[0].ink));
  layers.push(hubNode(hub, size));

  return h("div", { position: "relative", width: size, height: size, flexShrink: 0 }, layers);
}

/**
 * Puts a text element on a circle around the stack center and turns it to follow the circle.
 * `degrees` starts at the top and goes clockwise. `radius` is the distance in pixels to the middle of the text.
 */
function onCircle(size: number, degrees: number, radius: number, value: string, font: "stamp", fontSize: number, color: string, tracking = 0): Node {
  const rad = (degrees * Math.PI) / 180;
  const cx = size / 2 + radius * Math.sin(rad);
  const cy = size / 2 - radius * Math.cos(rad);
  const width = measure(value, font, tracking) * fontSize + 2;
  return h(
    "div",
    {
      position: "absolute",
      left: cx - width / 2,
      top: cy - fontSize / 2,
      width,
      height: fontSize,
      justifyContent: "center",
      alignItems: "center",
      transform: `rotate(${degrees}deg)`,
    },
    [text(value, font, fontSize, color, {}, tracking)],
  );
}

/** The rim text: the unit repeats to fill the circle, and the spacing makes the text close the circle exactly. */
function rim(unit: string, size: number, color: string): Node[] {
  const scale = size / 200;
  const circumference = 2 * Math.PI * RIM_R;
  const natural = measure(unit, "stamp", RIM_TRACKING) * RIM_SIZE;
  const times = Math.max(1, Math.round(circumference / natural));
  const chars = [...unit.repeat(times).trimEnd(), " "];
  const widths = chars.map((ch) => measure(ch, "stamp") + RIM_TRACKING);
  const total = widths.reduce((a, b) => a + b, 0);
  // The center of the rim letters is half a cap height outside the rim path, as with textPath in the app.
  const radius = (RIM_R + RIM_SIZE * 0.36) * scale;
  let at = 0;
  const nodes: Node[] = [];
  chars.forEach((ch, i) => {
    const angle = ((at + widths[i] / 2) / total) * 360;
    at += widths[i];
    if (ch === " ") return;
    nodes.push(onCircle(size, angle, radius, ch, "stamp", RIM_SIZE * scale, color));
  });
  return nodes;
}

function hubNode(hub: Hub, size: number): Node {
  const d = (size * HUB_R) / 100;
  const spindle = (w: number) => h("div", { width: w, height: w, borderRadius: w, backgroundColor: "#141414" });
  const base = {
    position: "absolute",
    left: (size - d) / 2,
    top: (size - d) / 2,
    width: d,
    height: d,
    borderRadius: d,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  };
  if (hub.kind === "art") {
    return h("div", base, [
      h("img", { position: "absolute", left: 0, top: 0, width: d, height: d, objectFit: "cover" }, [], { src: hub.src, width: d, height: d }),
      // A ring and the spindle hole on the art, as on a record label.
      h("div", { position: "absolute", left: 0, top: 0, width: d, height: d, borderRadius: d, border: `${size * 0.006}px solid ${EDGE}` }),
      h("div", { position: "absolute", left: (d - size * 0.045) / 2, top: (d - size * 0.045) / 2 }, [spindle(size * 0.045)]),
    ]);
  }
  if (hub.kind === "empty") return h("div", base, [spindle(size * 0.045)]);
  const numSize = Math.min(d * 0.24, (d * 0.78) / measure(hub.value, "display"));
  return h("div", { ...base, flexDirection: "column" }, [
    text(hub.value, "display", numSize, HUB_INK, { lineHeight: 0.9 }),
    text(hub.label.toUpperCase(), "stamp", d * 0.09, HUB_INK, { marginTop: d * 0.02 }, 0.12),
    h("div", { marginTop: d * 0.05 }, [spindle(d * 0.06)]),
  ]);
}

/** A small rank plate with its kg mark, as in the lists of the app. */
export function miniPlate(rank: number, size: number, palette: SharePalette): Node {
  const plate = palette.plates[Math.min(rank, 4)];
  const ring = size * 0.56;
  return h(
    "div",
    {
      position: "relative",
      width: size,
      height: size,
      borderRadius: size,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: plate.color,
      border: `${Math.max(2, size * 0.035)}px solid ${EDGE}`,
    },
    [
      h("div", {
        position: "absolute",
        left: (size - ring) / 2 - Math.max(2, size * 0.035),
        top: (size - ring) / 2 - Math.max(2, size * 0.035),
        width: ring,
        height: ring,
        borderRadius: ring,
        border: `${Math.max(1, size * 0.02)}px solid ${GROOVE}`,
      }),
      text(String(PLATE_KG[Math.min(rank, 4)]), "stamp", size * 0.38, plate.ink),
    ],
  );
}

export interface Row {
  main: string;
  sub?: string;
  plays: number;
}

/** A ranked list: a rank plate, the name (and a second line), and the count. */
export function runnerList(rows: Row[], firstRank: number, width: number, size: number, palette: SharePalette): Node {
  const plate = size * 1.7;
  const countW = size * 2.6;
  const nameW = width - plate - countW - size;
  return h(
    "div",
    { flexDirection: "column", width, gap: size * 0.55 },
    rows.map((row, i) =>
      h("div", { alignItems: "center", gap: size * 0.5 }, [
        miniPlate(firstRank + i, plate, palette),
        h("div", { flexDirection: "column", width: nameW, gap: size * 0.18 }, [
          text(clip(row.main.toUpperCase(), "stamp", size, nameW), "stamp", size, palette.ink),
          row.sub ? text(clip(row.sub, "body", size * 0.72, nameW), "body", size * 0.72, palette.soft) : null,
        ]),
        h("div", { width: countW, justifyContent: "flex-end" }, [text(formatCount(row.plays), "display", size * 1.15, palette.ink)]),
      ]),
    ),
  );
}

/** A barbell from the side, with one plate for each count. The plate height shows the count. */
export function loadedBar(plays: readonly number[], width: number, palette: SharePalette): Node {
  const items = plays.slice(0, 5);
  const max = Math.max(1, ...items);
  const W = 300;
  const H = 120;
  const plateW = 22;
  const gap = 4;
  const sleeveX = 92;
  const plates = items
    .map((p, i) => {
      const ph = 28 + (H - 36) * (p / max);
      return `<rect x="${sleeveX + i * (plateW + gap)}" y="${(H - ph) / 2}" width="${plateW}" height="${ph}" rx="4" fill="${palette.plates[i].color}" stroke="${EDGE}" stroke-width="1.5"/>`;
    })
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
    `<rect x="0" y="${H / 2 - 4}" width="${W}" height="8" rx="2" fill="#9a9da0"/>` +
    `<rect x="${sleeveX - 12}" y="${H / 2 - 14}" width="10" height="28" rx="2" fill="#5c5f62"/>` +
    plates +
    `<rect x="${sleeveX + items.length * (plateW + gap)}" y="${H / 2 - 14}" width="10" height="28" rx="2" fill="#5c5f62"/>` +
    `</svg>`;
  return svgImage(svg, width, (width * H) / W);
}

/** An up arrow for a gain, as tall as text of the given size. */
export function upArrow(size: number, color: string): Node {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 12"><path d="M5 0 10 6.2H6.6V12H3.4V6.2H0z" fill="${color}"/></svg>`;
  return svgImage(svg, size * 0.62, size * 0.75);
}

/** The top line of each image: a title on the left, and a note on the right or null. */
export function header(title: string, note: string | null, width: number, size: number, palette: SharePalette): Node {
  return h("div", { width, justifyContent: "space-between", alignItems: "center" }, [
    text(title.toUpperCase(), "stamp", size, palette.ink, {}, 0.14),
    note ? text(clip(note.toUpperCase(), "stamp", size, width * 0.5, 0.14), "stamp", size, palette.soft, {}, 0.14) : null,
  ]);
}

/** The bottom line of each image: the address of the app, and a note on the right or null. */
export function footer(host: string, width: number, size: number, palette: SharePalette, note: string | null = null): Node {
  return h("div", { width, justifyContent: "space-between", alignItems: "center" }, [
    text(host.toUpperCase(), "stamp", size, palette.soft, {}, 0.14),
    note ? text(clip(note.toUpperCase(), "stamp", size, width * 0.5, 0.14), "stamp", size, palette.soft, {}, 0.14) : null,
  ]);
}

/** A heading in the display style, one element for each line. */
export function display(lines: string[], size: number, color: string): Node {
  return h(
    "div",
    { flexDirection: "column" },
    lines.map((line) => text(line, "display", size, color, { lineHeight: 0.86 }, -0.005)),
  );
}
