import { cn } from "@/lib/utils";

import { levelColor } from "./gamify";

const SEGMENTS = 10;
const GAP = 6; // degrees between segments
const ARC = 270; // the ring is open at the bottom

function arc(r: number, from: number, to: number) {
  // angles in degrees, 0 = top, clockwise
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return `${60 + r * Math.cos(rad)} ${60 + r * Math.sin(rad)}`;
  };
  return `M ${p(from)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${p(to)}`;
}

/** Skill level 1-10: a ring of ten segments, as many lit as the level, number in the middle. */
export function LevelBadge({
  level,
  className,
  glow = false,
}: {
  level: number;
  className?: string;
  glow?: boolean;
}) {
  const color = levelColor(level);
  const step = ARC / SEGMENTS;
  const start = -ARC / 2;
  return (
    <span
      className={cn("relative inline-flex aspect-square shrink-0", className)}
      role="img"
      aria-label={`Level ${level}`}
    >
      <svg viewBox="0 0 120 120" className="size-full overflow-visible">
        {glow && <circle cx="60" cy="60" r="40" fill={color} opacity="0.22" className="blur-xl" />}
        <circle cx="60" cy="60" r="41" fill="var(--card)" stroke={color} strokeOpacity="0.35" />
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <path
            key={i}
            d={arc(51, start + i * step + GAP / 2, start + (i + 1) * step - GAP / 2)}
            fill="none"
            stroke={i < level ? color : "var(--viz-empty)"}
            strokeWidth="9"
            strokeLinecap="butt"
          />
        ))}
        <text
          x="60"
          y="62"
          textAnchor="middle"
          dominantBaseline="middle"
          fill={color}
          fontSize={level >= 10 ? 40 : 46}
          fontWeight="800"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {level}
        </text>
      </svg>
    </span>
  );
}
