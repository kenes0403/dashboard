import { Check, Link2, PartyPopper } from "lucide-react";
import { useState } from "react";

import type { Habit, Metric } from "@/api/client";
import { useToggleCheck } from "@/api/dashboard";
import { MetricQuickInput } from "@/components/metrics/MetricQuickInput";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { seriesVar } from "@/lib/colors";
import { fmtValue } from "@/lib/format";
import { cn } from "@/lib/utils";

import { Burst, StreakFlame } from "./GameBits";
import { xpForCheck } from "./gamify";
import { isQuota } from "./quota";
import { QuotaTile } from "./QuotaTile";

type Props = {
  habits: Habit[];
  today: string;
  /** metric that drives each habit, by habit id */
  drivers: Map<number, Metric>;
  /** today's value per metric id */
  values: Map<number, number>;
};

/** Big tappable tiles for today, scheduled habits first. */
export function TodayHabits({ habits, today, drivers, values }: Props) {
  const due = habits.filter((h) => h.due_today);
  const done = due.filter((h) => h.done_today).length;
  const perfect = due.length > 0 && done === due.length;
  const ordered = [...due, ...habits.filter((h) => !h.due_today)];
  const quotas = ordered.filter(isQuota);
  const plain = ordered.filter((h) => !isQuota(h));

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">Today</CardTitle>
        <CardAction className="text-sm text-muted-foreground tabular-nums">
          {done} of {due.length} done
        </CardAction>
        <div className="col-span-full h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]">
          <div
            className="h-full rounded-full transition-[width] duration-500 ease-out"
            style={{
              width: `${due.length ? (done / due.length) * 100 : 0}%`,
              background: perfect ? "var(--series-aqua)" : "var(--series-violet)",
            }}
          />
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        {perfect && (
          <div
            role="status"
            className="animate-fade-up flex items-center gap-3 rounded-xl px-4 py-3 text-white"
            style={{
              background: "linear-gradient(110deg, var(--series-aqua), var(--series-violet))",
            }}
          >
            <PartyPopper className="animate-pop size-6 shrink-0" />
            <div className="text-sm">
              <b>Perfect day!</b> Every habit done. +20 XP bonus.
            </div>
          </div>
        )}
        {quotas.length > 0 && (
          <div className="grid gap-2">
            <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Must do
            </div>
            <div className="grid items-start gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))] xl:grid-cols-[repeat(3,minmax(0,1fr))]">
              {quotas.map((h) => (
                <QuotaTile key={h.id} habit={h} today={today} />
              ))}
            </div>
          </div>
        )}
        <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plain.map((h) => (
            <HabitTile
              key={h.id}
              habit={h}
              today={today}
              driver={drivers.get(h.id)}
              value={drivers.has(h.id) ? (values.get(drivers.get(h.id)!.id) ?? null) : null}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function HabitTile({
  habit: h,
  today,
  driver,
  value,
}: {
  habit: Habit;
  today: string;
  driver?: Metric;
  value: number | null;
}) {
  const toggle = useToggleCheck();
  const [fx, setFx] = useState<{ key: number; xp: number } | null>(null);
  const color = seriesVar(h.color);
  const done = h.done_today;
  // current_streak still counts up to yesterday while today is open
  const streak = h.current_streak;

  const flip = () => {
    if (!done) setFx({ key: (fx?.key ?? 0) + 1, xp: xpForCheck(streak, h.due_today) });
    toggle.mutate({ habitId: h.id, day: today, done: !done });
  };

  const goal =
    driver && driver.target !== null
      ? `${driver.target_direction === "at_most" ? "≤" : "≥"} ${fmtValue(driver, driver.target)}`
      : null;

  return (
    <div
      className={cn(
        "relative overflow-visible rounded-xl border transition-colors duration-300",
        !h.due_today && !done && "opacity-60",
      )}
      style={
        done
          ? { background: color, borderColor: "transparent", color: "white" }
          : { borderLeft: `4px solid ${color}` }
      }
    >
      <button
        type="button"
        aria-pressed={done}
        aria-label={`${h.name}: ${done ? "done, tap to undo" : "mark done"}`}
        onClick={flip}
        className="flex w-full items-center gap-3 rounded-xl p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-safe:transition-transform"
      >
        <span
          key={done ? "on" : "off"}
          className={cn(
            "relative flex size-10 shrink-0 items-center justify-center rounded-full border-2",
            done ? "animate-pop border-white/70 bg-white/25" : "border-current",
          )}
          style={done ? undefined : { color }}
        >
          {done && <Check className="size-5" strokeWidth={3} />}
          {fx && done && <Burst key={fx.key} color="white" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{h.name}</span>
          <span
            className={cn(
              "flex items-center gap-1 text-xs",
              done ? "text-white/85" : "text-muted-foreground",
            )}
          >
            {!h.due_today ? (
              "Rest day · bonus +5 XP"
            ) : streak > 0 ? (
              <>
                <StreakFlame
                  streak={streak}
                  className="size-3.5"
                  color={done ? "white" : undefined}
                />
                {streak}-day streak
              </>
            ) : (
              "Start a streak"
            )}
          </span>
        </span>
      </button>

      {fx && done && (
        <span
          key={fx.key}
          className="animate-float-xp pointer-events-none absolute top-0 left-1/2 rounded-full bg-background px-2 py-0.5 text-xs font-semibold text-foreground shadow"
        >
          +{fx.xp} XP
        </span>
      )}

      {driver && (
        <div
          className={cn(
            "flex items-center gap-2 border-t px-3 py-2 text-xs",
            done ? "border-white/25 text-white/85" : "text-muted-foreground",
          )}
        >
          <Link2 className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate" title={driver.name}>
            {goal ?? driver.name}
          </span>
          <div
            className={cn(
              done &&
                "[&_input]:border-white/40 [&_input]:bg-white/15 [&_input]:text-white [&_input]:placeholder:text-white/70 [&_span]:text-white/85",
            )}
          >
            <MetricQuickInput metric={driver} day={today} value={value} />
          </div>
        </div>
      )}
    </div>
  );
}
