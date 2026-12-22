import { useId, type CSSProperties, type ReactNode } from "react";
import { plateFor } from "../plates";

interface PlateStackProps {
  /** The number of plates. The first plate is the largest. The maximum is 5. */
  count: number;
  /** The rank of the largest plate, which sets its color. The default is 0, the red plate. */
  first?: number;
  /** One unit of text. The component repeats it to fill the rim of the largest plate. */
  rimText?: string;
  /** The content of the hub at the center, for example a count or album art. */
  hub?: ReactNode;
  /** Set to true when the hub content is text, so that the spindle does not cover it. */
  hubIsText?: boolean;
  /**
   * - "drop": one spin that settles, when the parent has the `is-active` class.
   * - "loop": a slow continuous spin, for waiting states.
   * - "none": no motion.
   */
  motion?: "drop" | "loop" | "none";
  /** The accessible description of the picture. Without it, the stack is decorative. */
  label?: string;
  className?: string;
}

/** The radius of the steel hub, as a percentage of the radius of the largest plate. */
const HUB_R = 38;
/** The radius of the rim text path. Its circumference is 2πr. */
const RIM_R = 91;
const RIM_LENGTH = 2 * Math.PI * RIM_R;
/** The approximate number of rim characters that fill the circumference at the rim font size. */
const RIM_CHARS = 84;

/**
 * Repeats the unit until the text is approximately as long as the rim.
 * The text ends with a no-break space, because SVG removes a normal space at the end of the text.
 * Thus, the gap where the end of the text meets its start is equal to the other gaps.
 */
function fillRim(unit: string): string {
  const times = Math.max(1, Math.round(RIM_CHARS / unit.length));
  return unit.repeat(times).trimEnd() + "\u00A0";
}

/** A face-on stack of competition plates that also reads as a record. Each plate has a stamped weight mark. */
export default function PlateStack({ count, first = 0, rimText, hub, hubIsText = false, motion = "none", label, className = "" }: PlateStackProps) {
  const id = useId();
  const n = Math.max(1, Math.min(count, 5));
  const step = (100 - HUB_R - 2) / n;
  const radii = Array.from({ length: n }, (_, i) => 100 - i * step);

  return (
    <div
      className={`plate-stack plate-stack--${motion} ${className}`}
      style={{ "--hub": `${HUB_R}%` } as CSSProperties}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <div className="plate-stack__turn">
        <svg viewBox="0 0 200 200" className="plate-stack__disc">
          {rimText && (
            <defs>
              <path id={`${id}-rim`} d={`M100 100 m-${RIM_R} 0 a${RIM_R} ${RIM_R} 0 1 1 ${RIM_R * 2} 0 a${RIM_R} ${RIM_R} 0 1 1 -${RIM_R * 2} 0`} />
            </defs>
          )}
          {radii.map((r, i) => {
            const plate = plateFor(first + i);
            // Each plate stamps its weight at a different angle, so that the rotation of the stack is visible.
            const mid = r - step / 2;
            const angle = -90 + i * 67;
            const showStamp = !(rimText && i === 0) && step >= 11;
            return (
              <g key={i}>
                <circle cx="100" cy="100" r={r} fill={plate.color} stroke="var(--plate-edge)" strokeWidth="1.2" />
                <circle cx="100" cy="100" r={r - 2.2} fill="none" stroke="var(--groove)" strokeWidth="0.8" />
                {showStamp && (
                  <text
                    className="plate-stack__stamp"
                    fill={plate.ink}
                    fontSize={Math.min(10, step * 0.8)}
                    transform={`rotate(${angle} 100 100) translate(100 ${100 - mid})`}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {plate.kg} KG
                  </text>
                )}
              </g>
            );
          })}
          {rimText && (
            <text className="plate-stack__rim" fill={plateFor(first).ink}>
              <textPath href={`#${id}-rim`} textLength={RIM_LENGTH} lengthAdjust="spacing">
                {fillRim(rimText)}
              </textPath>
            </text>
          )}
          <circle cx="100" cy="100" r={HUB_R} fill="var(--hub-steel)" stroke="var(--plate-edge)" strokeWidth="1" />
          <circle cx="100" cy="100" r={HUB_R - 3} fill="none" stroke="var(--groove)" strokeWidth="0.6" />
        </svg>
      </div>
      <div className={`plate-stack__hub${hubIsText ? " plate-stack__hub--text" : ""}`}>{hub}</div>
      {!hubIsText && <span className="plate-stack__spindle" />}
    </div>
  );
}
