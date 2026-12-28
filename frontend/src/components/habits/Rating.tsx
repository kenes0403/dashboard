import { Flame, Swords, TrendingUp } from "lucide-react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import type { HabitProgress } from "@/api/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { levelColor } from "./gamify";
import { LevelBadge } from "./LevelBadge";

const LEVEL_ELO = [0, 500, 700, 850, 1000, 1150, 1300, 1500, 1750, 2000];

function Result({ win, className }: { win: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-md text-[11px] font-bold",
        win
          ? "bg-[color-mix(in_oklab,var(--series-green)_18%,transparent)] text-[var(--series-green)]"
          : "bg-[color-mix(in_oklab,var(--series-red)_16%,transparent)] text-[var(--series-red)]",
        className,
      )}
      title={win ? "Win" : "Loss"}
    >
      {win ? "W" : "L"}
    </span>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="grid gap-0.5 rounded-xl bg-muted/50 px-3 py-2">
      <span className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="text-lg leading-tight font-bold tabular-nums">{value}</span>
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}

/** Level badge, Elo, progress to the next level, today's match, form and stats. */
export function RatingCard({ p }: { p: HabitProgress }) {
  const color = levelColor(p.level);
  const span = p.next_level ? p.next_level - p.level_floor : 1;
  const frac = p.next_level ? Math.min(1, (p.elo - p.level_floor) / span) : 1;
  const left = p.due_today - p.done_today;

  return (
    <Card className="relative overflow-clip py-0">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-28 -left-20 size-80 rounded-full opacity-25 blur-3xl"
        style={{ background: color }}
      />
      <CardContent className="relative grid gap-5 p-5">
        <div className="grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
          <LevelBadge level={p.level} glow className="mx-auto size-32" />
          <div className="grid min-w-0 gap-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
                  Skill level {p.level}
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-extrabold tabular-nums">{p.elo}</span>
                  <span className="text-sm font-semibold text-muted-foreground">ELO</span>
                </div>
              </div>
              <div className="flex items-center gap-1" aria-label="Last 5 matches">
                {p.recent_results.length ? (
                  p.recent_results.map((w, i) => <Result key={i} win={w} />)
                ) : (
                  <span className="text-xs text-muted-foreground">No matches yet</span>
                )}
              </div>
            </div>
            <div className="grid gap-1">
              <div className="relative h-2.5 overflow-hidden rounded-full bg-[var(--viz-empty)]">
                <div
                  className="h-full rounded-full transition-[width] duration-700 ease-out"
                  style={{ width: `${frac * 100}%`, background: color }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>{p.level_floor}</span>
                <span>
                  {p.next_level
                    ? `${p.next_level - p.elo} Elo to level ${p.level + 1}`
                    : "Top level"}
                </span>
                <span>{p.next_level ?? "∞"}</span>
              </div>
            </div>
            <div
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm",
                p.perfect_today && "border-[var(--series-green)]/40",
              )}
            >
              <Swords className="size-4 shrink-0" style={{ color }} />
              {p.due_today === 0 ? (
                <span className="text-muted-foreground">No match today: nothing is due.</span>
              ) : p.perfect_today ? (
                <span>
                  <b className="text-[var(--series-green)]">Today won</b>: {p.done_today}/
                  {p.due_today} habits ·{" "}
                  <span className="tabular-nums">+{p.recent[0]?.delta ?? p.win_gain}</span> Elo
                </span>
              ) : (
                <span>
                  Today's match: <b className="tabular-nums">{p.done_today}</b>/{p.due_today}.{" "}
                  <span className="text-muted-foreground">
                    {left} more to win <b className="text-foreground tabular-nums">+{p.win_gain}</b>{" "}
                    Elo
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Matches" value={p.matches} hint={`${p.wins} W · ${p.losses} L`} />
          <Stat label="Win rate" value={`${p.win_rate}%`} hint="last 20" />
          <Stat label="Win streak" value={p.win_streak} hint={`best ${p.best_win_streak}`} />
          <Stat label="Peak" value={p.peak_elo} hint={`level ${p.peak_level}`} />
        </div>
      </CardContent>
    </Card>
  );
}

type Point = { date: string; elo: number };

function EloTip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as Point;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="text-muted-foreground">{fmtDay(p.date)}</div>
      <div className="font-semibold tabular-nums">{p.elo} Elo</div>
    </div>
  );
}

/** Elo over the last 30 days and the last 10 matches. */
export function MatchHistory({ p }: { p: HabitProgress }) {
  const color = levelColor(p.level);
  const elos = p.history.map((h) => h.elo);
  const lo = Math.min(...elos, p.level_floor) - 20;
  const hi = Math.max(...elos, p.next_level ?? p.elo) + 20;
  const lines = LEVEL_ELO.filter((e) => e > lo && e < hi);
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="size-4" /> Match history
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          A day is a match: do every habit due to win.
        </p>
      </CardHeader>
      <CardContent className="grid gap-4">
        {p.history.length > 1 && (
          <div className="h-36">
            <ResponsiveContainer>
              <AreaChart data={p.history} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="elo-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => fmtDay(d)}
                  minTickGap={40}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                />
                <YAxis
                  domain={[lo, hi]}
                  width={36}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                />
                {lines.map((e) => (
                  <ReferenceLine
                    key={e}
                    y={e}
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                    label={{
                      value: `Lv ${LEVEL_ELO.indexOf(e) + 1}`,
                      position: "insideTopLeft",
                      fill: "var(--muted-foreground)",
                      fontSize: 10,
                    }}
                  />
                ))}
                <Tooltip content={(t) => <EloTip {...t} />} />
                <Area
                  type="monotone"
                  dataKey="elo"
                  stroke={color}
                  strokeWidth={2.5}
                  fill="url(#elo-fill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        {p.recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            The season has started. Finish every habit due today to win your first match.
          </p>
        ) : (
          <ul className="grid divide-y">
            {p.recent.map((m) => (
              <li key={m.date} className="flex items-center gap-3 py-2 text-sm">
                <Result win={m.win} />
                <span className="w-14 shrink-0 text-muted-foreground">{fmtDay(m.date)}</span>
                <span className="flex-1 tabular-nums">
                  {m.done}/{m.due}
                  {m.win && m.delta > 25 && (
                    <span className="ml-2 inline-flex items-center gap-0.5 text-xs text-[var(--series-orange)]">
                      <Flame className="size-3" /> bonus
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "w-12 text-right font-semibold tabular-nums",
                    m.delta >= 0 ? "text-[var(--series-green)]" : "text-[var(--series-red)]",
                  )}
                >
                  {m.delta >= 0 ? `+${m.delta}` : m.delta}
                </span>
                <span className="w-12 text-right text-muted-foreground tabular-nums">{m.elo}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
