import { plateFor } from "../plates";

interface LoadedBarProps {
  /** The play counts in rank order. The first count is the largest plate. The maximum is 5. */
  plays: readonly number[];
  /** The accessible description of the picture. */
  label: string;
}

/**
 * A barbell seen from the side, loaded with one plate for each entry.
 * The plate height shows the plays of the entry, relative to the first entry. The colour shows the rank.
 */
export default function LoadedBar({ plays, label }: LoadedBarProps) {
  const items = plays.slice(0, 5);
  const max = Math.max(1, ...items);
  const W = 300;
  const H = 120;
  const plateW = 22;
  const gap = 4;
  const sleeveX = 92;
  return (
    <svg className="loaded-bar" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <rect x="0" y={H / 2 - 4} width={W} height="8" rx="2" fill="var(--bar-steel)" />
      <rect x={sleeveX - 12} y={H / 2 - 14} width="10" height="28" rx="2" fill="var(--bar-collar)" />
      {items.map((p, i) => {
        // The smallest plate keeps a visible height, so that a small count still reads as a plate.
        const h = 28 + (H - 36) * (p / max);
        const x = sleeveX + i * (plateW + gap);
        return (
          <rect
            key={i}
            x={x}
            y={(H - h) / 2}
            width={plateW}
            height={h}
            rx="4"
            fill={plateFor(i).color}
            stroke="var(--plate-edge)"
            strokeWidth="1.5"
          />
        );
      })}
      <rect
        x={sleeveX + items.length * (plateW + gap)}
        y={H / 2 - 14}
        width="10"
        height="28"
        rx="2"
        fill="var(--bar-collar)"
      />
    </svg>
  );
}
