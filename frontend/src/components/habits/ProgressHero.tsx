import { Flame, Sparkles, Target } from "lucide-react";
import { useState } from "react";

import type { HabitProgress } from "@/api/client";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDay, fromISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { flameColor } from "./gamify";

const R = 52;
const C = 2 * Math.PI * R;

/** Level ring, XP bar, today's score and the last two weeks at a glance. */
export function ProgressHero({ p }: { p: HabitProgress }) {
  const span = Math.max(1, p.next_level - p.level_floor);
  const frac = Math.min(1, (p.xp - p.level_floor) / span);

  // "+N XP" floats up whenever XP grows (render-time derived state, no effect)
  const [seenXp, setSeenXp] = useState(p.xp);
  const [gain, setGain] = useState<{ n: number; key: number } | null>(null);
  if (p.xp !== seenXp) {
    setSeenXp(p.xp);
    if (p.xp > seenXp) setGain({ n: p.xp - seenXp, key: (gain?.key ?? 0) + 1 });
  }

  return (
    <Card className="relative overflow-hidden py-0">
      {/* soft glow in the level colour */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-16 size-72 rounded-full opacity-25 blur-3xl"
        style={{ background: "var(--series-violet)" }}
      />
      <CardContent className="relative grid gap-5 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="relative mx-auto size-32" title={`${p.xp} XP in total`}>
          <svg viewBox="0 0 120 120" className="size-full -rotate-90">
            <defs>
              <linearGradient id="lvl" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--series-violet)" />
                <stop offset="100%" stopColor="var(--series-magenta)" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r={R} fill="none" stroke="var(--viz-empty)" strokeWidth="9" />
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke="url(#lvl)"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - frac)}
              className="transition-[stroke-dashoffset] duration-700 ease-out"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[10px] font-medium tracking-widest text-muted-foreground uppercase">
              Level
            </span>
            <span key={p.level} className="animate-pop text-4xl font-bold tabular-nums">
              {p.level}
            </span>
          </div>
          {gain && (
            <span
              key={gain.key}
              className="animate-float-xp pointer-events-none absolute top-2 left-1/2 rounded-full bg-[var(--series-violet)] px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-white shadow"
            >
              +{gain.n} XP
            </span>
          )}
        </div>

        <div className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">{p.title}</h2>
            <span className="text-sm text-muted-foreground tabular-nums">
              {p.xp} XP · {p.next_level - p.xp} to level {p.level + 1}
            </span>
          </div>

          <div
            className="relative h-3 overflow-hidden rounded-full bg-[var(--viz-empty)]"
            role="progressbar"
            aria-label="XP to the next level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(frac * 100)}
          >
            <div
              className="animate-shimmer h-full rounded-full transition-[width] duration-700 ease-out"
              style={{
                width: `${Math.max(frac * 100, 3)}%`,
                backgroundColor: "var(--series-violet)",
              }}
            />
          </div>

          <div className="flex flex-wrap gap-2 text-sm">
            <Chip>
              <Target className="size-4" style={{ color: "var(--series-aqua)" }} />
              Today{" "}
              <b className="tabular-nums">
                {p.done_today}/{p.due_today}
              </b>
            </Chip>
            <Chip>
              <Sparkles className="size-4" style={{ color: "var(--series-yellow)" }} />
              <b className="tabular-nums">+{p.xp_today}</b> XP today
            </Chip>
            <Chip>
              <Flame
                className={cn("size-4", p.perfect_streak >= 3 && "animate-flicker")}
                style={{
                  color: flameColor(p.perfect_streak),
                  fill: p.perfect_streak ? flameColor(p.perfect_streak) : "none",
                }}
              />
              <b className="tabular-nums">{p.perfect_streak}</b>
              {p.perfect_streak === 1 ? " perfect day" : " perfect days"} in a row
            </Chip>
          </div>

          <Consistency days={p.days} />
        </div>
      </CardContent>
    </Card>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background/60 px-2.5 py-1 backdrop-blur">
      {children}
    </span>
  );
}

/** 14 small bars: the share of due habits done each day; full and green = perfect. */
function Consistency({ days }: { days: HabitProgress["days"] }) {
  return (
    <div className="flex h-10 items-end gap-1" aria-label="Last 14 days">
      {days.map((d, i) => {
        const f = d.due ? d.done / d.due : 0;
        const perfect = d.due > 0 && d.done >= d.due;
        const last = i === days.length - 1;
        return (
          <div
            key={d.date}
            className="flex h-full flex-1 flex-col justify-end"
            title={`${fmtDay(d.date)}: ${d.due ? `${d.done} of ${d.due}` : "nothing due"}`}
          >
            <div
              className={cn(
                "animate-fade-up w-full rounded-sm transition-[height] duration-500",
                last && "ring-2 ring-ring/40",
              )}
              style={{
                height: d.due ? `${Math.max(f * 100, 12)}%` : "12%",
                background: !d.due
                  ? "var(--viz-empty)"
                  : perfect
                    ? "var(--series-aqua)"
                    : f > 0
                      ? "var(--series-violet)"
                      : "var(--viz-empty)",
                opacity: perfect || !d.due ? 1 : 0.35 + f * 0.65,
                animationDelay: `${i * 25}ms`,
              }}
            />
            <span className="mt-1 hidden text-center text-[10px] text-muted-foreground sm:block">
              {"SMTWTFS"[fromISO(d.date).getDay()]}
            </span>
          </div>
        );
      })}
    </div>
  );
}
