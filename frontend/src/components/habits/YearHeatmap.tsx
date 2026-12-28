import { addDays, addMonths, endOfMonth, format, getISODay, parseISO } from "date-fns";
import { enUS } from "date-fns/locale";
import { useMemo, useState } from "react";

import type { Habit } from "@/api/client";
import { seriesVar } from "@/lib/colors";
import { fmtDay, iso, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn } from "@/lib/utils";

type State = "done" | "missed" | "off" | "future";
type Day = { date: string; day: number; state: State };
type Month = { key: string; label: string; short: string; offset: number; days: Day[] };

const LABEL: Record<State, string> = {
  done: "done",
  missed: "missed",
  off: "day off",
  future: "",
};

/**
 * One habit's history as month calendars, full width, oldest month on top so a new month
 * appears at the bottom. Pick one month or show them all.
 * Done = habit colour; scheduled but missed = neutral fill; not scheduled = outline only.
 */
export function YearHeatmap({
  habit,
  checks,
  today,
  start,
}: {
  habit: Habit;
  checks: Set<string>;
  today: string;
  start: string;
}) {
  const months = useMemo(() => {
    const out: Month[] = [];
    let first = parseISO(`${start.slice(0, 7)}-01`);
    const last = parseISO(`${today.slice(0, 7)}-01`);
    while (first <= last) {
      const end = endOfMonth(first);
      const days: Day[] = [];
      for (let d = first; d <= end; d = addDays(d, 1)) {
        const key = iso(d);
        days.push({
          date: key,
          day: d.getDate(),
          state: checks.has(key)
            ? "done"
            : key > today || key < start
              ? "future"
              : habit.days_of_week.includes(getISODay(d))
                ? "missed"
                : "off",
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
      first = addMonths(first, 1);
    }
    return out;
  }, [habit.days_of_week, checks, today, start]);

  const [picked, setPicked] = useState<string>("all");
  const shown = picked === "all" ? months : months.filter((m) => m.key === picked);
  const color = seriesVar(habit.color);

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

      {shown.map((m) => {
        const due = m.days.filter((d) => d.state === "done" || d.state === "missed").length;
        const done = m.days.filter((d) => d.state === "done").length;
        return (
          <section key={m.key} className="grid gap-2" aria-label={m.label}>
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold">{m.label}</h4>
              <span className="text-xs text-muted-foreground tabular-nums">
                {done} done{due > 0 && ` · ${Math.round((done / due) * 100)}% of scheduled`}
              </span>
            </div>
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
                    d.state === "future" ? fmtDay(d.date) : `${fmtDay(d.date)}: ${LABEL[d.state]}`
                  }
                  className={cn(
                    "flex h-8 items-center justify-center rounded-md text-[11px] tabular-nums sm:h-9",
                    d.state === "done" && "font-semibold text-white",
                    d.state === "missed" && "bg-[var(--viz-empty)] text-muted-foreground",
                    d.state === "off" && "border border-[var(--viz-grid)] text-muted-foreground",
                    d.state === "future" &&
                      "border border-[var(--viz-grid)]/40 text-muted-foreground/50",
                    d.date === today && "ring-2 ring-foreground/60 ring-offset-1 ring-offset-card",
                  )}
                  style={d.state === "done" ? { background: color } : undefined}
                >
                  {d.day}
                </span>
              ))}
            </div>
          </section>
        );
      })}

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-[2px]" style={{ background: color }} /> done
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-[2px] bg-[var(--viz-empty)]" /> missed
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-[2px] border border-[var(--viz-grid)]" /> day off
        </span>
      </div>
    </div>
  );
}
