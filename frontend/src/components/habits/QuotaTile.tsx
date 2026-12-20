import { Link } from "@tanstack/react-router";
import { Check, Minus, Plus, Zap } from "lucide-react";

import type { Habit } from "@/api/client";
import { useSetHabitCount } from "@/api/dashboard";
import { Button } from "@/components/ui/button";
import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

import { StreakFlame } from "./GameBits";

const trackOf = (source: string) => (source.startsWith("apps:support") ? "support" : "devops");

/**
 * A daily must-do ("apply to 10 jobs with a custom resume"): progress toward the number.
 * Counted from Applications automatically, or logged here with − / +.
 */
export function QuotaTile({
  habit: h,
  today,
  compact,
}: {
  habit: Habit;
  today: string;
  compact?: boolean;
}) {
  const setCount = useSetHabitCount();
  const color = seriesVar(h.color);
  const done = h.done_today;
  const n = h.count_today;
  const pct = Math.min(100, (n / h.target) * 100);
  const log = (next: number) =>
    setCount.mutate({ habitId: h.id, day: today, count: Math.max(0, next) });

  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border p-3",
        !h.due_today && !done && "opacity-60",
        done && "border-transparent",
      )}
      style={
        done
          ? { background: `color-mix(in oklab, ${color} 16%, transparent)` }
          : { borderLeft: `4px solid ${color}` }
      }
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full border-2",
            done && "animate-pop border-transparent text-white",
          )}
          style={done ? { background: color } : { borderColor: color, color }}
        >
          {done ? <Check className="size-4" strokeWidth={3} /> : <Zap className="size-3.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" title={h.name}>
            {h.name}
          </span>
          {!compact && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {h.current_streak > 0 ? (
                <>
                  <StreakFlame streak={h.current_streak} className="size-3.5" />
                  {h.current_streak}-day streak
                </>
              ) : h.due_today ? (
                "Start a streak"
              ) : (
                "Not scheduled today"
              )}
            </span>
          )}
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {n}
          <span className="font-normal text-muted-foreground">/{h.target}</span>
        </span>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out"
          style={{ width: `${pct}%`, background: done ? "var(--series-aqua)" : color }}
        />
      </div>

      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {h.source ? (
          <>
            <span className="min-w-0 flex-1 truncate">
              {done ? "Done for today" : `${Math.max(0, h.target - n)} to go`} · counted from
              Applications
            </span>
            <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
              <Link to="/applications" search={{ track: trackOf(h.source) }}>
                Open
              </Link>
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate">
              {done ? "Done for today" : `${Math.max(0, h.target - n)} to go`}
            </span>
            <Button
              size="icon"
              variant="outline"
              className="size-7"
              aria-label={`${h.name}: one less`}
              disabled={n === 0 || setCount.isPending}
              onClick={() => log(n - 1)}
            >
              <Minus />
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="size-7"
              aria-label={`${h.name}: one more`}
              disabled={setCount.isPending}
              onClick={() => log(n + 1)}
            >
              <Plus />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
