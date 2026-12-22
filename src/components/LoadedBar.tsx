import type { CSSProperties } from "react";
import { plateFor } from "../plates";

interface LoadedBarProps {
  /** The play counts in rank order. The first count is the largest plate. The maximum is 5. */
  plays: readonly number[];
  /** The accessible description of the picture. */
  label: string;
}

const W = 300;
const H = 120;
const MID = H / 2;
const PLATE_W = 22;
const GAP = 4;
/** The x position of the shoulder: the fixed collar between the shaft and the sleeve. */
const SHOULDER_X = 80;
const SHOULDER_W = 6;
/** The x position of the first plate, against the shoulder. */
const SLEEVE_X = SHOULDER_X + SHOULDER_W + 1;
const COLLAR_W = 11;
const COLLAR_H = 20;

/**
 * A barbell seen from the side, loaded with one plate for each entry.
 * The plate height shows the plays of the entry, relative to the first entry. The color shows the rank.
 *
 * When a parent has the `is-active` class, the bar starts empty.
 * The plates slide on from the right one at a time, then the clamp collar locks them.
 */
export default function LoadedBar({ plays, label }: LoadedBarProps) {
  const items = plays.slice(0, 5);
  const max = Math.max(1, ...items);
  const collarX = SLEEVE_X + items.length * (PLATE_W + GAP) - GAP + 1;
  // Each part starts fully past the right edge of the picture.
  const travel = (x: number) => `${W - x + 4}px`;
  return (
    <svg className="loaded-bar" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <rect x="0" y={MID - 3} width={SHOULDER_X} height="6" fill="var(--bar-steel)" />
      <rect x={SHOULDER_X} y={MID - 7} width={W - SHOULDER_X} height="14" rx="2" fill="var(--bar-steel)" />
      <rect x={SHOULDER_X + 1} y={MID - 6} width={W - SHOULDER_X - 2} height="2" fill="rgb(255 255 255 / 0.18)" />
      <rect x={SHOULDER_X} y={MID - 13} width={SHOULDER_W} height="26" rx="1.5" fill="var(--bar-collar)" />
      {items.map((p, i) => {
        // The smallest plate keeps a visible height, so that a small count still reads as a plate.
        const h = 28 + (H - 36) * (p / max);
        const x = SLEEVE_X + i * (PLATE_W + GAP);
        return (
          <rect
            key={i}
            className="loaded-bar__plate"
            style={{ "--i": i, "--travel": travel(x) } as CSSProperties}
            x={x}
            y={(H - h) / 2}
            width={PLATE_W}
            height={h}
            rx="4"
            fill={plateFor(i).color}
            stroke="var(--plate-edge)"
            strokeWidth="1.5"
          />
        );
      })}
      <g className="loaded-bar__collar" style={{ "--i": items.length, "--travel": travel(collarX) } as CSSProperties}>
        <rect x={collarX} y={MID - COLLAR_H / 2} width={COLLAR_W} height={COLLAR_H} rx="2" fill="var(--bar-collar)" />
        <rect x={collarX} y={MID - 0.75} width={COLLAR_W} height="1.5" fill="rgb(0 0 0 / 0.35)" />
        <rect
          className="loaded-bar__lever"
          x={collarX + 1}
          y={MID - COLLAR_H / 2 - 3}
          width={COLLAR_W + 3}
          height="3"
          rx="1.5"
          fill="var(--bar-collar)"
        />
      </g>
    </svg>
  );
}
