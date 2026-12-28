import { Check, PartyPopper } from "lucide-react";
import { useState } from "react";

import type { Habit } from "@/api/client";
import { useToggleCheck } from "@/api/dashboard";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

import { Burst, StreakFlame } from "./GameBits";

type Props = {
  habits: Habit[];
  today: string;
  /** Elo for winning today (finishing every habit due) */
  winGain: number;
};

/** Big tappable tiles for today, scheduled habits first. */
export function TodayHabits({ habits, today, winGain }: Props) {
  const due = habits.filter((h) => h.due_today);
  const done = due.filter((h) => h.done_today).length;
  const perfect = due.length > 0 && done === due.length;
  const ordered = [...due, ...habits.filter((h) => !h.due_today)];

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">Today's match</CardTitle>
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
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3">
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
              <b>Day won!</b> Every habit done. +{winGain} Elo.
            </div>
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ordered.map((h) => (
            <HabitTile key={h.id} habit={h} today={today} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function HabitTile({ habit: h, today }: { habit: Habit; today: string }) {
  const toggle = useToggleCheck();
  const [fx, setFx] = useState(0);
  const color = seriesVar(h.color);
  const done = h.done_today;
  // current_streak still counts up to yesterday while today is open
  const streak = h.current_streak;

  const flip = () => {
    if (!done) setFx(fx + 1);
    toggle.mutate({ habitId: h.id, day: today, done: !done });
  };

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
          {fx > 0 && done && <Burst key={fx} color="white" />}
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
              "Rest day · not in today's match"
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
    </div>
  );
}
