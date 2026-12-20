import { Link } from "@tanstack/react-router";
import { addDays, differenceInMinutes, format, parseISO, startOfDay } from "date-fns";
import { AlertCircle, ArrowRight, Check, Flame, Plus, Video } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { calColor, useCalendars, useEvents } from "@/api/calendar";
import type { GEvent, TodayTask } from "@/api/client";
import {
  useCompleteTask,
  useEntries,
  useHabits,
  useMetrics,
  useToday,
  useToggleCheck,
} from "@/api/dashboard";
import { useEducationStats, useResources } from "@/api/education";
import { EventDialog, type Draft } from "@/components/calendar/EventDialog";
import { fmtRange } from "@/components/calendar/eventUtils";
import { ColorDot } from "@/components/common";
import { kindOf, progressLabel } from "@/components/education/kinds";
import { ProgressUpdate } from "@/components/education/ProgressUpdate";
import { ProgressBar } from "@/components/education/ResourceCard";
import { isQuota } from "@/components/habits/quota";
import { QuotaTile } from "@/components/habits/QuotaTile";
import { ProjectTag } from "@/components/kanban/ProjectTag";
import { MetricQuickInput } from "@/components/metrics/MetricQuickInput";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/lib/auth";
import { seriesVar } from "@/lib/colors";
import { fmtDay, todayISO } from "@/lib/dates";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

function greeting(h: number) {
  if (h < 5) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-5 shadow-soft",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function More({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
    >
      {children} <ArrowRight className="size-3" />
    </Link>
  );
}

function Ring({ value, size = 76 }: { value: number; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90" aria-hidden>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={7}
        className="stroke-muted"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={7}
        strokeLinecap="round"
        stroke="var(--primary)"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, value))}
        className="transition-[stroke-dashoffset] duration-700 ease-out"
      />
    </svg>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Agenda({ onNew, onOpen }: { onNew: () => void; onOpen: (e: GEvent) => void }) {
  const now = useNow();
  const start = startOfDay(now);
  const events = useEvents(start.toISOString(), addDays(start, 1).toISOString());
  const list = events.data ?? [];
  const allDay = list.filter((e) => e.all_day);
  const timed = list.filter((e) => !e.all_day);
  const nextIdx = timed.findIndex((e) => parseISO(e.end) > now);

  return (
    <Panel
      title="Schedule"
      action={
        <div className="flex items-center gap-2">
          <Button size="icon-xs" variant="ghost" aria-label="New event" onClick={onNew}>
            <Plus />
          </Button>
          <More to="/calendar">Calendar</More>
        </div>
      }
    >
      {events.isPending ? (
        <Skeleton className="h-40" />
      ) : !list.length ? (
        <button
          type="button"
          onClick={onNew}
          className="flex flex-col items-center gap-1 rounded-xl border border-dashed py-10 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          <span>Nothing scheduled today.</span>
          <span className="text-xs">Plan a focus block →</span>
        </button>
      ) : (
        <div className="flex flex-col gap-2">
          {allDay.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => onOpen(e)}
              className="truncate rounded-lg px-3 py-1.5 text-left text-sm font-medium"
              style={{ background: `color-mix(in oklab, ${calColor(e.color)} 18%, var(--card))` }}
            >
              {e.title} <span className="font-normal text-muted-foreground">· all day</span>
            </button>
          ))}
          <ol className="relative flex flex-col">
            {timed.map((e, i) => {
              const s = parseISO(e.start);
              const en = parseISO(e.end);
              const past = en <= now;
              const live = s <= now && now < en;
              const c = calColor(e.color);
              const gap = i > 0 ? differenceInMinutes(s, parseISO(timed[i - 1].end)) : 0;
              return (
                <li key={e.id}>
                  {i === nextIdx && !live && (
                    <div className="flex items-center gap-2 py-1 pl-[3.6rem]" aria-label="Now">
                      <span className="size-1.5 rounded-full bg-[var(--series-red)]" />
                      <span className="h-px flex-1 bg-[var(--series-red)]/60" />
                      <span className="text-[10px] font-medium text-[var(--series-red)] tabular-nums">
                        {format(now, "h:mm")}
                      </span>
                    </div>
                  )}
                  {gap >= 45 && i !== nextIdx && (
                    <div className="py-0.5 pl-[3.6rem] text-[11px] text-muted-foreground/70">
                      {Math.floor(gap / 60) ? `${Math.floor(gap / 60)}h ` : ""}
                      {gap % 60 ? `${gap % 60}m ` : ""}free
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(e)}
                    className={cn(
                      "group flex w-full items-stretch gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-muted/60",
                      past && "opacity-50",
                    )}
                  >
                    <span className="w-12 shrink-0 pt-1 text-right text-xs text-muted-foreground tabular-nums">
                      {format(s, "h:mm")}
                      <span className="block text-[10px]">{format(s, "a")}</span>
                    </span>
                    <span
                      className={cn(
                        "flex min-w-0 flex-1 flex-col rounded-lg border-l-[3px] px-3 py-2",
                        live && "ring-1 ring-primary/30",
                      )}
                      style={{
                        borderLeftColor: c,
                        background: `color-mix(in oklab, ${c} ${live ? 18 : 10}%, var(--card))`,
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{e.title}</span>
                        {live && (
                          <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                            NOW
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {fmtRange(s, en)}
                        {e.location && ` · ${e.location}`}
                      </span>
                    </span>
                    {e.meet_url && !past && (
                      <a
                        href={e.meet_url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(ev) => ev.stopPropagation()}
                        aria-label="Join video call"
                        className="flex items-center self-center rounded-lg p-2 text-primary hover:bg-primary/10"
                      >
                        <Video className="size-4" />
                      </a>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Panel>
  );
}

function FocusTasks({ dueTasks, doing }: { dueTasks: TodayTask[]; doing: TodayTask[] }) {
  const complete = useCompleteTask();
  const today = todayISO();
  const rows = [...dueTasks, ...doing];
  const [finished, setFinished] = useState<Set<number>>(new Set());
  const done = (t: TodayTask) => {
    setFinished((s) => new Set(s).add(t.id));
    complete.mutate(t.id);
  };

  return (
    <Panel title="Focus" action={<More to="/tasks">Projects</More>}>
      {!rows.length ? (
        <p className="rounded-xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
          Nothing due and nothing in progress. Pick something from the backlog.
        </p>
      ) : (
        <ul className="-mx-1.5 flex flex-col">
          {rows.slice(0, 8).map((t) => {
            const overdue = t.due_date !== null && t.due_date < today;
            const isDone = finished.has(t.id);
            return (
              <li
                key={t.id}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-1.5 py-2 transition-all duration-300 hover:bg-muted/50",
                  isDone && "opacity-40",
                )}
              >
                <button
                  type="button"
                  disabled={isDone}
                  onClick={() => done(t)}
                  aria-label="Mark as done"
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors",
                    isDone
                      ? "border-[var(--series-green)] bg-[var(--series-green)] text-white"
                      : "border-muted-foreground/40 text-transparent hover:border-[var(--series-green)] hover:text-[var(--series-green)]",
                  )}
                >
                  <Check className="size-3" strokeWidth={3} />
                </button>
                <span className={cn("min-w-0 flex-1 truncate text-sm", isDone && "line-through")}>
                  {t.title}
                </span>
                <Link
                  to="/tasks/$boardId"
                  params={{ boardId: String(t.board_id) }}
                  className="hidden shrink-0 sm:inline"
                >
                  <ProjectTag name={t.board_name} color={t.board_color} />
                </Link>
                {t.due_date ? (
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 text-xs tabular-nums",
                      overdue ? "font-medium text-destructive" : "text-primary",
                    )}
                  >
                    {overdue && <AlertCircle className="size-3" />}
                    {t.due_date === today ? "today" : fmtDay(t.due_date)}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-muted-foreground">{t.column_name}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** Daily quotas ("apply to 10 jobs with a custom resume"); hidden when none is due. */
function MustDo() {
  const today = todayISO();
  const habits = useHabits(today);
  const due = (habits.data ?? []).filter((h) => h.due_today && isQuota(h));
  if (!due.length) return null;
  const done = due.filter((h) => h.done_today).length;
  return (
    <Panel
      title={`Must do today · ${done}/${due.length}`}
      action={<More to="/habits">Habits</More>}
    >
      <div className="grid gap-2">
        {due.map((h) => (
          <QuotaTile key={h.id} habit={h} today={today} compact />
        ))}
      </div>
    </Panel>
  );
}

function Habits() {
  const today = todayISO();
  const habits = useHabits(today);
  const toggle = useToggleCheck();
  const due = (habits.data ?? []).filter((h) => h.due_today && !isQuota(h));
  return (
    <Panel title="Habits" action={<More to="/habits">All</More>}>
      {habits.isPending ? (
        <Skeleton className="h-24" />
      ) : !due.length ? (
        <p className="text-sm text-muted-foreground">
          No habits today.{" "}
          <Link to="/habits" className="text-primary hover:underline">
            Add one
          </Link>
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {due.map((h) => {
            const c = seriesVar(h.color);
            return (
              <button
                key={h.id}
                type="button"
                aria-pressed={h.done_today}
                onClick={() => toggle.mutate({ habitId: h.id, day: today, done: !h.done_today })}
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-all duration-200 active:scale-[0.98]",
                  h.done_today
                    ? "border-transparent font-medium"
                    : "border-border/70 hover:bg-muted/50",
                )}
                style={
                  h.done_today
                    ? { background: `color-mix(in oklab, ${c} 18%, var(--card))` }
                    : undefined
                }
              >
                <span
                  className="flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors"
                  style={{ borderColor: c, background: h.done_today ? c : "transparent" }}
                >
                  {h.done_today && <Check className="size-3 text-white" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                {h.current_streak > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground tabular-nums">
                    <Flame className="size-3 text-[var(--series-orange)]" />
                    {h.current_streak}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function Metrics() {
  const today = todayISO();
  const metrics = useMetrics();
  const entries = useEntries(today, today);
  const valueOf = (id: number) => entries.data?.find((e) => e.metric_id === id)?.value ?? null;
  return (
    <Panel title="Log today" action={<More to="/habits">Charts</More>}>
      {metrics.isPending ? (
        <Skeleton className="h-24" />
      ) : !metrics.data?.length ? (
        <p className="text-sm text-muted-foreground">
          No metrics yet.{" "}
          <Link to="/habits" className="text-primary hover:underline">
            Add one
          </Link>
        </p>
      ) : (
        <ul className="-mx-1.5 flex flex-col">
          {metrics.data.map((m) => (
            <li
              key={m.id}
              className="flex items-center gap-3 rounded-lg px-1.5 py-1.5 hover:bg-muted/40"
            >
              <ColorDot token={m.color} />
              <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
              <MetricQuickInput metric={m} day={today} value={valueOf(m.id)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** What I'm learning now, with one-tap progress updates. */
function Learning() {
  const resources = useResources();
  const stats = useEducationStats();
  const active = (resources.data ?? []).filter((r) => r.status === "in_progress").slice(0, 4);
  const st = stats.data;
  return (
    <Panel title="Learning" action={<More to="/education">Education</More>}>
      {st && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ["pages this month", Math.round(st.pages_month)],
            ["courses this year", st.courses_done_year],
            ["books this year", st.books_done_year],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-muted/50 px-2 py-2">
              <div className="text-lg font-semibold tabular-nums">{value}</div>
              <div className="text-[11px] leading-tight text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>
      )}
      {resources.isPending ? (
        <Skeleton className="h-20" />
      ) : !active.length ? (
        <p className="text-sm text-muted-foreground">
          Nothing in progress.{" "}
          <Link to="/education" className="text-primary hover:underline">
            Pick a course or a book
          </Link>
        </p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {active.map((r) => {
            const Icon = kindOf(r.kind).icon;
            return (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {progressLabel(r)}
                  </span>
                  <ProgressUpdate r={r} compact />
                </div>
                <ProgressBar r={r} />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function TodayPage() {
  const now = useNow();
  const today = todayISO();
  const me = useMe();
  const summary = useToday(today);
  const cals = useCalendars();
  const start = useMemo(() => startOfDay(now), [now]);
  const events = useEvents(start.toISOString(), addDays(start, 1).toISOString());
  const [draft, setDraft] = useState<Draft | null>(null);
  const s = summary.data;
  const learn = useEducationStats(today).data;

  const first = (me.data?.name ?? "").split(" ")[0];
  const habitsLeft = s ? s.habits_due - s.habits_done : 0;
  const progress = s
    ? (s.habits_done + s.metrics_logged) / Math.max(1, s.habits_due + s.metrics_total)
    : 0;
  const upcoming = (events.data ?? []).filter((e) => !e.all_day && parseISO(e.end) > now);
  const next = upcoming[0];
  const overdue = s?.tasks.filter((t) => t.overdue).length ?? 0;

  const newEvent = () => {
    const st = new Date(now);
    st.setMinutes(0, 0, 0);
    st.setHours(st.getHours() + 1);
    setDraft({ mode: "new", start: st, end: new Date(st.getTime() + 3600_000), allDay: false });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* hero */}
      <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-soft md:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full opacity-60 blur-3xl"
          style={{
            background:
              "radial-gradient(closest-side, color-mix(in oklab, var(--primary) 28%, transparent), transparent)",
          }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">{format(now, "EEEE, MMMM d")}</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              {greeting(now.getHours())}
              {first && `, ${first}`}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {next
                ? parseISO(next.start) <= now
                  ? `Now: ${next.title}, until ${format(parseISO(next.end), "h:mm a")}.`
                  : `Next: ${next.title} at ${format(parseISO(next.start), "h:mm a")}.`
                : "No more events today."}
              {s &&
                s.tasks.length > 0 &&
                ` ${s.tasks.length} task${s.tasks.length > 1 ? "s" : ""} due.`}
            </p>
          </div>
          <div className="flex items-center gap-6">
            <div className="relative">
              <Ring value={progress} />
              <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
                {Math.round(progress * 100)}%
              </span>
            </div>
            <div
              className={cn(
                "grid grid-cols-2 gap-x-6 gap-y-3",
                s?.quotas_due ? "sm:grid-cols-5" : "sm:grid-cols-4",
              )}
            >
              {s && s.quotas_due > 0 && (
                <Stat
                  label="Must do"
                  value={`${s.quotas_done}/${s.quotas_due}`}
                  sub={s.quotas_done === s.quotas_due ? "all done" : "quotas today"}
                />
              )}
              <Stat
                label="Habits"
                value={s ? `${s.habits_done}/${s.habits_due}` : "—"}
                sub={
                  !s
                    ? undefined
                    : !s.habits_due
                      ? "none today"
                      : habitsLeft
                        ? `${habitsLeft} left`
                        : "all done"
                }
              />
              <Stat
                label="Metrics"
                value={s ? `${s.metrics_logged}/${s.metrics_total}` : "—"}
                sub="logged"
              />
              <Stat
                label="Learning, week"
                value={learn ? `+${Math.round(learn.percent_week)}%` : "—"}
                sub={
                  !learn
                    ? undefined
                    : learn.pages_week
                      ? `${Math.round(learn.pages_week)} pages`
                      : `${learn.study_days_week} study days`
                }
              />
              <Stat
                label="Due"
                value={s ? s.tasks.length : "—"}
                sub={
                  overdue ? <span className="text-destructive">{overdue} overdue</span> : "tasks"
                }
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Agenda onNew={newEvent} onOpen={(e) => setDraft({ mode: "edit", event: e })} />
          <Learning />
        </div>
        <div className="flex flex-col gap-5">
          <MustDo />
          <FocusTasks dueTasks={s?.tasks ?? []} doing={s?.doing ?? []} />
          <Habits />
          <Metrics />
        </div>
      </div>

      {draft && cals.data && (
        <EventDialog
          key={draft.mode === "edit" ? draft.event.id : "new"}
          draft={draft}
          calendars={cals.data}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  );
}
