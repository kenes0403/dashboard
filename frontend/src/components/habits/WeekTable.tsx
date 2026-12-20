import { Check, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { addDays, startOfISOWeek } from "date-fns";
import { useState } from "react";

import type { Habit } from "@/api/client";
import { useToggleCheck } from "@/api/dashboard";
import { ColorDot } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { seriesVar } from "@/lib/colors";
import { dateRange, fmtDay, fromISO, iso, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { StreakFlame } from "./GameBits";

/** Mon..Sun toggles for the shown week; future days are locked. */
function WeekCells({
  habit,
  week,
  checks,
  today,
}: {
  habit: Habit;
  week: string[];
  checks: Set<string>;
  today: string;
}) {
  const toggle = useToggleCheck();
  return (
    <div className="flex gap-1">
      {week.map((d) => {
        const done = checks.has(d);
        const dow = fromISO(d).getDay() || 7;
        const scheduled = habit.days_of_week.includes(dow);
        const future = d > today;
        return (
          <button
            key={d}
            type="button"
            // a quota counted from Applications is ticked by the applications themselves
            disabled={future || !!habit.source}
            aria-pressed={done}
            aria-label={`${habit.name}, ${fmtDay(d)}`}
            title={habit.source ? `${fmtDay(d)} · counted from Applications` : fmtDay(d)}
            onClick={() => toggle.mutate({ habitId: habit.id, day: d, done: !done })}
            className={cn(
              "flex size-8 items-center justify-center rounded-md border text-white transition",
              future && "opacity-30",
              d === today && "ring-2 ring-ring/50",
              !done && (scheduled ? "bg-[var(--viz-empty)]" : "border-dashed bg-transparent"),
            )}
            style={
              done ? { background: seriesVar(habit.color), borderColor: "transparent" } : undefined
            }
          >
            {done && <Check className="size-4" />}
          </button>
        );
      })}
    </div>
  );
}

/** Mon..Sun grid per habit, with streaks; step back a week to fix a forgotten check. */
export function WeekTable({
  habits: list,
  byHabit,
  today,
  focusId,
  onSelect,
  onEdit,
}: {
  habits: Habit[];
  byHabit: Map<number, Set<string>>;
  today: string;
  focusId?: number;
  onSelect: (id: number) => void;
  onEdit: (h: Habit) => void;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const monday = addDays(startOfISOWeek(fromISO(today)), 7 * weekOffset);
  const week = dateRange(iso(monday), iso(addDays(monday, 6)));

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Week</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="pb-2 text-left font-normal">Habit</th>
              <th className="pb-2 font-normal">
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label="Previous week"
                    onClick={() => setWeekOffset(weekOffset - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  {week.map((d, i) => (
                    <span
                      key={d}
                      className={cn(
                        "w-8 text-center",
                        d === today && "font-semibold text-foreground",
                      )}
                      title={fmtDay(d)}
                    >
                      {WEEKDAYS_SHORT[i]}
                    </span>
                  ))}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label="Next week"
                    disabled={weekOffset >= 0}
                    onClick={() => setWeekOffset(weekOffset + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
                {weekOffset < 0 && (
                  <button
                    type="button"
                    className="mt-1 text-xs underline"
                    onClick={() => setWeekOffset(0)}
                  >
                    {fmtDay(week[0])} – {fmtDay(week[6])} · back to this week
                  </button>
                )}
              </th>
              <th className="pb-2 text-right font-normal">Streak</th>
              <th className="pb-2 text-right font-normal">Best</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((h) => (
              <tr
                key={h.id}
                className={cn("border-t", focusId === h.id && "bg-muted/40")}
                onClick={() => onSelect(h.id)}
              >
                <td className="py-2 pr-3">
                  <div className="flex items-center gap-2 font-medium">
                    <ColorDot token={h.color} />
                    {h.name}
                    {(h.target > 1 || h.source) && (
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {h.count_today}/{h.target} today
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2">
                  <div className="pl-7">
                    <WeekCells
                      habit={h}
                      week={week}
                      today={today}
                      checks={byHabit.get(h.id) ?? new Set()}
                    />
                  </div>
                </td>
                <td className="py-2 text-right tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <StreakFlame streak={h.current_streak} className="size-3.5" />
                    {h.current_streak}
                  </span>
                </td>
                <td className="py-2 text-right text-muted-foreground tabular-nums">
                  {h.best_streak}
                </td>
                <td className="py-2 pl-2 text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${h.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(h);
                    }}
                  >
                    <Pencil />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
