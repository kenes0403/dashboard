import { addDays, addMonths, endOfMonth, format, getISODay, parseISO } from "date-fns";
import { enUS } from "date-fns/locale";
import { useMemo, useState } from "react";

import type { Habit } from "@/api/client";
import { fmtDay, iso, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn } from "@/lib/utils";

const COLOR = "var(--series-green)";
type Day = {
  date: string;
  day: number;
  due: number;
  done: number;
  /** -1 = nothing due, -2 = future, else 0 */
  level: number;
};
type Month = { key: string; label: string; short: string; offset: number; days: Day[] };

/**
 * All habits together, a day per cell that fills from the bottom up with the share of that
 * day's habits done: 2 of 4 = half full, all = full.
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
          level: due.length ? 0 : -1,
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
                  "relative flex h-8 items-center justify-center overflow-hidden rounded-md text-[11px] tabular-nums sm:h-9",
                  d.due > 0 && "bg-[var(--viz-empty)]",
                  d.done > 0 && "font-semibold",
                  d.done >= d.due && d.due > 0
                    ? "text-white"
                    : d.due > 0 && "text-muted-foreground",
                  d.level === -1 && "border border-[var(--viz-grid)] text-muted-foreground",
                  d.level === -2 && "border border-[var(--viz-grid)]/40 text-muted-foreground/50",
                  d.date === today && "ring-2 ring-foreground/60 ring-offset-1 ring-offset-card",
                )}
              >
                {d.done > 0 && (
                  <span
                    aria-hidden
                    className="absolute inset-x-0 bottom-0 transition-[height] duration-500 ease-out"
                    style={{ height: `${Math.min(1, d.done / d.due) * 100}%`, background: COLOR }}
                  />
                )}
                <span className="relative">{d.day}</span>
              </span>
            ))}
          </div>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          Less
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <span
              key={f}
              className="relative size-3 overflow-hidden rounded-[3px] bg-[var(--viz-empty)]"
            >
              <span
                className="absolute inset-x-0 bottom-0"
                style={{ height: `${f * 100}%`, background: COLOR }}
              />
            </span>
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
