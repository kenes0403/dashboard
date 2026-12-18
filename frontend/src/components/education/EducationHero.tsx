import {
  BookCheck,
  BookOpen,
  Flame,
  GraduationCap,
  Quote,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { EducationStats } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { QUOTES } from "./quotes";

const randomIndex = (not?: number) => {
  let i = Math.floor(Math.random() * QUOTES.length);
  if (i === not) i = (i + 1) % QUOTES.length;
  return i;
};

/** A different quote on every visit; the arrows pick another. */
export function QuoteBanner() {
  const [i, setI] = useState(() => randomIndex());
  const q = QUOTES[i];
  return (
    <Card className="relative overflow-hidden py-0">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          background:
            "linear-gradient(120deg, var(--series-violet), var(--series-blue) 50%, var(--series-aqua))",
        }}
      />
      <CardContent className="relative flex items-start gap-4 p-5">
        <Quote
          aria-hidden
          className="mt-1 size-7 shrink-0"
          style={{ color: "var(--series-violet)" }}
        />
        <figure key={i} className="animate-fade-up min-w-0 flex-1">
          <blockquote className="text-lg leading-snug font-medium text-balance sm:text-xl">
            {q.text}
          </blockquote>
          <figcaption className="mt-1.5 text-sm text-muted-foreground">— {q.author}</figcaption>
        </figure>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Another quote"
          title="Another quote"
          onClick={() => setI(randomIndex(i))}
        >
          <RefreshCw />
        </Button>
      </CardContent>
    </Card>
  );
}

function Tile({
  icon,
  color,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  color: string;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="animate-fade-up flex items-center gap-3 rounded-xl border bg-card p-3.5 shadow-soft">
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-xl"
        style={{ background: `color-mix(in oklab, ${color} 15%, transparent)`, color }}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-xl leading-tight font-semibold tabular-nums">{value}</div>
        {hint && <div className="truncate text-[11px] text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

const n = (v: number) => (Number.isInteger(v) ? v : Math.round(v));

/** Headline numbers plus a 30-day strip of study days. */
export function EducationStatsRow({ s }: { s: EducationStats }) {
  const year = new Date().getFullYear();
  const maxSessions = Math.max(1, ...s.days.map((d) => d.sessions));
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile
          icon={<BookOpen className="size-5" />}
          color="var(--series-orange)"
          label="Pages this month"
          value={n(s.pages_month)}
          hint={`${n(s.pages_week)} this week`}
        />
        <Tile
          icon={<GraduationCap className="size-5" />}
          color="var(--series-violet)"
          label={`Courses done in ${year}`}
          value={s.courses_done_year}
          hint={`${s.done} finished in total`}
        />
        <Tile
          icon={<BookCheck className="size-5" />}
          color="var(--series-blue)"
          label={`Books read in ${year}`}
          value={s.books_done_year}
          hint={`${n(s.pages_year)} pages this year`}
        />
        <Tile
          icon={<TrendingUp className="size-5" />}
          color="var(--series-aqua)"
          label="In progress"
          value={s.in_progress}
          hint={
            s.avg_progress !== null
              ? `avg ${Math.round(s.avg_progress)}% · ${s.backlog + s.shelf} waiting`
              : `${s.backlog + s.shelf} waiting`
          }
        />
        <Tile
          icon={
            <Flame
              className={cn("size-5", s.study_streak >= 3 && "animate-flicker")}
              style={{ fill: s.study_streak ? "currentColor" : "none" }}
            />
          }
          color="var(--series-red)"
          label="Study streak"
          value={`${s.study_streak} ${s.study_streak === 1 ? "day" : "days"}`}
          hint={`best ${s.best_study_streak}`}
        />
      </div>
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-xs text-muted-foreground">Last 30 days</span>
        <div className="flex flex-1 gap-[3px]" aria-label="Study activity, last 30 days">
          {s.days.map((d, i) => (
            <div
              key={d.date}
              title={`${fmtDay(d.date)}: ${
                d.sessions
                  ? `${d.sessions} ${d.sessions === 1 ? "update" : "updates"}${d.pages ? `, ${n(d.pages)} pages` : ""}`
                  : "no study"
              }`}
              className="animate-fade-up h-4 flex-1 rounded-[3px]"
              style={{
                background: d.sessions ? "var(--series-violet)" : "var(--viz-empty)",
                opacity: d.sessions ? 0.45 + (d.sessions / maxSessions) * 0.55 : 1,
                animationDelay: `${i * 12}ms`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
