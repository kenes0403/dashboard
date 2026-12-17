import { Flame } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { flameColor } from "./gamify";

export function StreakFlame({
  streak,
  className,
  color,
}: {
  streak: number;
  className?: string;
  /** override the heat colour, e.g. white on a filled tile */
  color?: string;
}) {
  const c = color ?? flameColor(streak);
  return (
    <Flame
      aria-hidden
      className={cn("size-4", streak >= 3 && "animate-flicker", className)}
      style={{ color: c, fill: streak > 0 ? c : "none" }}
    />
  );
}

/** A few dots flying out of the centre; remount (change key) to replay. */
export function Burst({ color }: { color: string }) {
  const n = 10;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI;
        const r = 38 + (i % 3) * 10;
        return (
          <span
            key={i}
            className="animate-burst absolute top-1/2 left-1/2 size-2 rounded-full"
            style={
              {
                background: i % 2 ? color : "var(--series-yellow)",
                "--dx": `${Math.cos(a) * r}px`,
                "--dy": `${Math.sin(a) * r}px`,
              } as CSSProperties
            }
          />
        );
      })}
    </span>
  );
}
