import { addDays, addMonths, endOfMonth, format, getISODay, parseISO } from "date-fns";
import { enUS } from "date-fns/locale";
import { useMemo, useState } from "react";

import type { Habit } from "@/api/client";
import { fmtDay, iso, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn } from "@/lib/utils";

const COLOR = "var(--series-green)";
// fill strength for 1..4 (a quarter, half, three quarters, all done)
const STRENGTH = [0, 30, 55, 80, 100];

type Day = {
  date: string;
  day: number;
  due: number;
  done: number;
  /** 0 = nothing done, 1..4 = how much, -1 = nothing due, -2 = future */
  level: number;
};
type Month = { key: string; label: string; short: string; offset: number; days: Day[] };

function level(due: number, done: number): number {
  if (due === 0) return -1;
  if (done >= due) return 4;
  if (done === 0) return 0;
  return Math.min(3, Math.ceil((done / due) * 4));
}

function fill(lv: number): string | undefined {
  if (lv <= 0) return undefined;
  return lv === 4 ? COLOR : `color-mix(in oklab, ${COLOR} ${STRENGTH[lv]}%, var(--viz-empty))`;
}

/**
 * All habits together, a day per cell, coloured by how much of that day's habits was done:
 * all done = full colour, partly done = lighter shades, nothing done = grey.
 * Month calendars across the full width, oldest on top (a new month appears at the bottom).
 */
export function YearHeatmap({
  habits,
  byHabit,
  today,
  start,
}: {
  habits: Habit[];
  byHabit: Map<number, Set<string>>;
  today: string;
  /** first day to show (1st of a month) */
  start: string;
}) {
  const months = useMemo(() => {
    // a habit counts from the day it was created (or its first check-in, if earlier)
    const born = new Map(
      habits.map((h) => {
        let first = iso(new Date(h.created_at));
        for (const d of byHabit.get(h.id) ?? []) if (d < first) first = d;
        return [h.id, first];
      }),
    );
    const out: Month[] = [];
    const last = parseISO(`${today.slice(0, 7)}-01`);
    for (let first = parseISO(start); first <= last; first = addMonths(first, 1)) {
      const end = endOfMonth(first);
      const days: Day[] = [];
      for (let d = first; d <= end; d = addDays(d, 1)) {
        const key = iso(d);
        const dow = getISODay(d);
        if (key > today) {
          days.push({ date: key, day: d.getDate(), due: 0, done: 0, level: -2 });
          continue;
        }
        const due = habits.filter(
          (h) => (born.get(h.id) ?? key) <= key && h.days_of_week.includes(dow),
        );
        const done = due.filter((h) => byHabit.get(h.id)?.has(key)).length;
        days.push({
          date: key,
          day: d.getDate(),
          due: due.length,
          done,
          level: level(due.length, done),
        });
      }
      out.push({
        key: iso(first).slice(0, 7),
        label: format(first, "LLLL yyyy", { locale: enUS }),
        short: format(first, first.getFullYear() === last.getFullYear() ? "LLL" : "LLL yy", {
          locale: enUS,
        }),
        offset: getISODay(first) - 1,
        days,
      });
    }
    return out;
  }, [habits, byHabit, today, start]);

  const [picked, setPicked] = useState<string>("all");
  const shown = picked === "all" ? months : months.filter((m) => m.key === picked);

  return (
    <div className="grid gap-4">
      {months.length > 1 && (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Month">
          {[{ key: "all", short: "All" }, ...months].map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={picked === m.key}
              onClick={() => setPicked(m.key)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                picked === m.key
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {m.short}
            </button>
          ))}
        </div>
      )}

      {shown.map((m) => (
        <section key={m.key} className="grid gap-2" aria-label={m.label}>
          <h4 className="text-sm font-semibold">{m.label}</h4>
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {WEEKDAYS_SHORT.map((w) => (
              <span key={w} className="text-center text-[10px] text-muted-foreground">
                {w}
              </span>
            ))}
            {Array.from({ length: m.offset }, (_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {m.days.map((d) => (
              <span
                key={d.date}
                title={
                  d.level === -2
                    ? fmtDay(d.date)
                    : d.level === -1
                      ? `${fmtDay(d.date)}: nothing scheduled`
                      : `${fmtDay(d.date)}: ${d.done} of ${d.due} done`
                }
                className={cn(
                  "flex h-8 items-center justify-center rounded-md text-[11px] tabular-nums sm:h-9",
                  d.level >= 3 && "font-semibold text-white",
                  d.level >= 1 && d.level < 3 && "font-medium text-foreground",
                  d.level === 0 && "bg-[var(--viz-empty)] text-muted-foreground",
                  d.level === -1 && "border border-[var(--viz-grid)] text-muted-foreground",
                  d.level === -2 && "border border-[var(--viz-grid)]/40 text-muted-foreground/50",
                  d.date === today && "ring-2 ring-foreground/60 ring-offset-1 ring-offset-card",
                )}
                style={d.level >= 1 ? { background: fill(d.level) } : undefined}
              >
                {d.day}
              </span>
            ))}
          </div>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          Less
          {[0, 1, 2, 3, 4].map((lv) => (
            <span
              key={lv}
              className={cn("size-3 rounded-[3px]", lv === 0 && "bg-[var(--viz-empty)]")}
              style={lv ? { background: fill(lv) } : undefined}
            />
          ))}
          More
        </span>
        <span className="flex items-center gap-1">
          <span className="size-3 rounded-[3px] border border-[var(--viz-grid)]" /> nothing
          scheduled
        </span>
      </div>
    </div>
  );
}
