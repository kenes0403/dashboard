import { cn } from "@/lib/utils";

import { levelColor } from "./gamify";

const R = 46;
const C = 2 * Math.PI * R;
const OPEN = 0.18; // the ring leaves a gap at the bottom

/**
 * Skill level 1-10: a dark disc with a bold number, and a solid arc around it that fills
 * with the level (one tenth per level), in the level's colour.
 */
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
  const track = C * (1 - OPEN);
  const fill = track * Math.min(1, Math.max(0, level / 10));
  // start at the bottom-left end of the gap, run clockwise
  const rotate = 90 + (OPEN * 360) / 2;
  return (
    <span
      className={cn("relative inline-flex aspect-square shrink-0", className)}
      role="img"
      aria-label={`Level ${level}`}
    >
      <svg viewBox="0 0 120 120" className="size-full overflow-visible">
        {glow && <circle cx="60" cy="60" r="44" fill={color} opacity="0.25" className="blur-xl" />}
        <circle cx="60" cy="60" r="56" fill="#16171c" />
        <g transform={`rotate(${rotate} 60 60)`}>
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke="#2b2d35"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${track} ${C}`}
          />
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${fill} ${C}`}
            style={{ filter: `drop-shadow(0 0 3px ${color})` }}
          />
        </g>
        <text
          x="60"
          y="63"
          textAnchor="middle"
          dominantBaseline="middle"
          fill={color}
          fontSize={level >= 10 ? 44 : 54}
          fontWeight="900"
          fontStyle="italic"
          style={{ fontVariantNumeric: "tabular-nums", letterSpacing: "-2px" }}
        >
          {level}
        </text>
      </svg>
    </span>
  );
}
