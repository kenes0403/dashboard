import { Lock } from "lucide-react";

import type { HabitProgress } from "@/api/client";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { MEDAL_ICONS, TIERS } from "./gamify";

type Medal = HabitProgress["medals"][number];

/** A hexagonal medal in its tier's metal; locked ones are flat grey. */
function MedalIcon({ m }: { m: Medal }) {
  const Icon = MEDAL_ICONS[m.icon] ?? Lock;
  const t = TIERS[m.tier];
  const id = `medal-${m.id}`;
  return (
    <span className="relative inline-flex size-16 items-center justify-center">
      <svg viewBox="0 0 64 64" className="absolute inset-0 size-full" aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={t.from} />
            <stop offset="100%" stopColor={t.to} />
          </linearGradient>
        </defs>
        <polygon
          points="32,2 58,17 58,47 32,62 6,47 6,17"
          fill={`url(#${id})`}
          stroke={m.tier ? "rgba(255,255,255,0.55)" : "var(--border)"}
          strokeWidth="2"
        />
        {m.tier > 0 && (
          <polygon
            points="32,9 52,20.5 52,43.5 32,55 12,43.5 12,20.5"
            fill="none"
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1.5"
          />
        )}
      </svg>
      <Icon
        className={cn(
          "relative size-6",
          m.tier
            ? "text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]"
            : "text-muted-foreground/60",
        )}
      />
    </span>
  );
}

/** Medals with four tiers each: bronze, silver, gold, diamond. */
export function Medals({ medals }: { medals: Medal[] }) {
  const tiers = medals.reduce((n, m) => n + m.tier, 0);
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">Medals</CardTitle>
        <CardAction className="text-sm text-muted-foreground tabular-nums">
          {tiers}/{medals.length * 4}
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3">
          {medals.map((m, i) => {
            const prev = m.tier ? m.goals[m.tier - 1] : 0;
            const frac = m.next_goal ? (m.value - prev) / (m.next_goal - prev) : 1;
            return (
              <li
                key={m.id}
                className="animate-fade-up flex items-center gap-3"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <MedalIcon m={m} />
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-semibold">{m.name}</span>
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: m.tier ? TIERS[m.tier].to : undefined }}
                    >
                      {m.tier ? TIERS[m.tier].name : "Locked"}
                    </span>
                  </div>
                  <div className="flex gap-1" aria-hidden>
                    {m.goals.map((g, k) => (
                      <span
                        key={g}
                        className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--viz-empty)]"
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: k < m.tier ? "100%" : k === m.tier ? `${frac * 100}%` : "0%",
                            background: TIERS[k + 1].to,
                          }}
                        />
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {m.description}:{" "}
                    <span className="tabular-nums">
                      {m.value}
                      {m.next_goal ? ` / ${m.next_goal}` : " · maxed"}
                    </span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
