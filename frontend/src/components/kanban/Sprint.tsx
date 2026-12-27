import { addDays, parseISO } from "date-fns";
import {
  CalendarClock,
  CalendarRange,
  History,
  ListPlus,
  Play,
  Plus,
  Settings2,
  Target,
  Undo2,
  Zap,
} from "lucide-react";
import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import type { CurrentSprint, Sprint, SprintTask } from "@/api/client";
import { useBoards, useCompleteTask } from "@/api/dashboard";
import {
  useBacklog,
  useCurrentSprint,
  useAddSprintTask,
  usePlanTask,
  useSetSprintPrefs,
  useSprint,
  useSprintPrefs,
  useSprints,
  useStartTask,
  useUpdateSprint,
} from "@/api/sprints";
import { EmptyState } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDay, iso, todayISO } from "@/lib/dates";

import { ProjectTag } from "./ProjectTag";
import { TaskCardBody } from "./TaskCard";
import { TaskDialog } from "./TaskDialog";

const LANES = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
] as const;
const LENGTH = 14;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Target = "current" | "next";

// ------------------------------------------------------------------ header

function Goal({ sprint }: { sprint: Sprint }) {
  const save = useUpdateSprint();
  const [text, setText] = useState(sprint.goal ?? "");
  const commit = () => {
    if (text.trim() !== (sprint.goal ?? "")) save.mutate({ id: sprint.id, goal: text });
  };
  return (
    <label className="flex items-center gap-2 rounded-xl border border-dashed px-3 py-2 focus-within:border-primary/50 focus-within:bg-card">
      <Target className="size-4 shrink-0 text-primary" />
      <span className="sr-only">Sprint goal</span>
      <input
        value={text}
        maxLength={2000}
        placeholder="Sprint goal: what should be true in two weeks?"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur(), e.preventDefault())}
        className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground"
      />
    </label>
  );
}

function Bar({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="grid gap-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{hint}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--viz-empty)]">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${Math.min(100, value * 100)}%` }}
        />
      </div>
    </div>
  );
}

type BurnRow = { day: string; ideal: number; remaining: number | null };

function BurnTip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as BurnRow;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="text-muted-foreground">{fmtDay(p.day)}</div>
      {p.remaining !== null && (
        <div>
          <span className="font-medium tabular-nums">{p.remaining}</span> left
        </div>
      )}
      <div className="text-muted-foreground">
        on track: <span className="tabular-nums">{p.ideal.toFixed(1)}</span>
      </div>
    </div>
  );
}

/** Open tasks left each day vs a straight line to zero on the last day. */
function Burndown({ sprint }: { sprint: Sprint }) {
  const start = parseISO(sprint.starts_on);
  const left = new Map(sprint.burndown.map((p) => [p.day, p.remaining]));
  const data: BurnRow[] = Array.from({ length: LENGTH }, (_, i) => {
    const day = iso(addDays(start, i));
    return {
      day,
      ideal: sprint.total * (1 - i / (LENGTH - 1)),
      remaining: left.get(day) ?? null,
    };
  });
  return (
    <div className="h-32 w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
          <XAxis
            dataKey="day"
            tickFormatter={(d: string) => fmtDay(d).split(" ")[1]}
            interval={1}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={24}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
          />
          <Tooltip content={(p) => <BurnTip {...p} />} />
          <Line
            dataKey="ideal"
            stroke="var(--muted-foreground)"
            strokeOpacity={0.5}
            strokeDasharray="4 4"
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="remaining"
            stroke="var(--primary)"
            strokeWidth={2.5}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ cards

function SprintCard({ t, onOpen }: { t: SprintTask; onOpen: () => void }) {
  const complete = useCompleteTask();
  const start = useStartTask();
  const plan = usePlanTask();
  const done = t.lane === "done";
  return (
    <li className="group rounded-xl border border-border/70 bg-card p-3 shadow-soft transition hover:border-primary/30">
      <div
        role="button"
        tabIndex={0}
        aria-label={`Open ${t.title}`}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpen();
          }
        }}
        className="cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <TaskCardBody
          task={t}
          done={done}
          showSprint={false}
          onComplete={() => complete.mutate(t.id)}
        />
      </div>
      <div className="mt-2 flex items-center gap-1">
        <ProjectTag name={t.board_name} color={t.board_color} />
        <span className="truncate text-[11px] text-muted-foreground">{t.column_name}</span>
        <span className="ml-auto flex gap-0.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100">
          {t.lane === "todo" && (
            <Button
              size="icon-sm"
              variant="ghost"
              title="Start: move to In progress"
              aria-label={`Start ${t.title}`}
              onClick={() => start.mutate(t.id)}
            >
              <Play />
            </Button>
          )}
          {!done && (
            <Button
              size="icon-sm"
              variant="ghost"
              title="Back to the backlog"
              aria-label={`Move ${t.title} back to the backlog`}
              onClick={() => plan.mutate({ id: t.id, target: "backlog" })}
            >
              <Undo2 />
            </Button>
          )}
        </span>
      </div>
    </li>
  );
}

// ------------------------------------------------------------------ planner

function Planner({
  sprint,
  initial,
  onClose,
}: {
  sprint: CurrentSprint;
  initial: Target;
  onClose: () => void;
}) {
  const backlog = useBacklog(true);
  const plan = usePlanTask();
  const [target, setTarget] = useState<Target>(initial);
  const next = useSprint(target === "next" ? (sprint.next?.id ?? null) : null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = (backlog.data ?? []).filter((t) => !q || t.title.toLowerCase().includes(q));
  const groups = new Map<number, SprintTask[]>();
  for (const t of rows) groups.set(t.board_id, [...(groups.get(t.board_id) ?? []), t]);
  const nextStart = sprint.next?.starts_on ?? iso(addDays(parseISO(sprint.ends_on), 1));
  const planned = target === "next" ? (next.data?.tasks ?? []) : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Plan a sprint</DialogTitle>
          <DialogDescription>
            Open tasks from every project. Add them to this sprint, or line up the next one.
          </DialogDescription>
        </DialogHeader>
        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          {(
            [
              ["current", `This sprint · ${sprint.number}`],
              ["next", `Next · ${sprint.number + 1} from ${fmtDay(nextStart)}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={target === id}
              onClick={() => setTarget(id)}
              className={
                target === id
                  ? "rounded-lg bg-card px-3 py-1.5 text-sm font-medium shadow-soft"
                  : "rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
              }
            >
              {label}
            </button>
          ))}
        </div>
        <QuickAdd target={target} />
        {planned.length > 0 && (
          <div className="grid gap-1 rounded-xl border border-primary/20 bg-primary/5 p-2">
            <span className="px-2 text-xs font-medium text-primary">
              Planned for sprint {sprint.number + 1} · {planned.length}
            </span>
            <ul className="grid">
              {planned.map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-1">
                  <ProjectTag name={t.board_name} color={t.board_color} />
                  <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${t.title} from the next sprint`}
                    onClick={() => plan.mutate({ id: t.id, target: "backlog" })}
                  >
                    <Undo2 />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Input
          placeholder="Search the backlog"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {backlog.isPending ? (
          <Skeleton className="h-40" />
        ) : groups.size === 0 ? (
          <EmptyState>
            {q
              ? "No tasks match."
              : "The backlog is empty. Add a task above, or create tasks on your project boards."}
          </EmptyState>
        ) : (
          <div className="grid min-w-0 gap-4">
            {[...groups.values()].map((list) => (
              <div key={list[0].board_id} className="grid gap-1">
                <ProjectTag
                  name={list[0].board_name}
                  color={list[0].board_color}
                  className="w-fit"
                />
                <ul className="grid">
                  {list.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{t.title}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {t.column_name}
                          {t.sprint_id !== null && " · was in an earlier sprint"}
                          {t.due_date && ` · due ${fmtDay(t.due_date)}`}
                          {t.priority > 0 && ` · ${["", "low", "medium", "high"][t.priority]}`}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 shrink-0"
                        disabled={plan.isPending && plan.variables?.id === t.id}
                        onClick={() => plan.mutate({ id: t.id, target })}
                      >
                        <Plus /> Add
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const PROJECT_KEY = "lifeos.sprint.project";

/** New task straight into a sprint: title + project. */
function QuickAdd({ target }: { target: Target }) {
  const boards = useBoards();
  const add = useAddSprintTask();
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState(() => localStorage.getItem(PROJECT_KEY) ?? "");
  const list = boards.data ?? [];
  const board = list.find((b) => String(b.id) === picked) ?? list[0];
  if (!board) return null;
  const submit = () => {
    if (!title.trim()) return;
    add.mutate(
      { board_id: board.id, title: title.trim(), target },
      { onSuccess: () => setTitle("") },
    );
  };
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input
        value={title}
        maxLength={300}
        placeholder={
          target === "next" ? "New task for the next sprint" : "New task for this sprint"
        }
        onChange={(e) => setTitle(e.target.value)}
        className="min-w-0 flex-1"
      />
      <Select
        value={String(board.id)}
        onValueChange={(v) => {
          localStorage.setItem(PROJECT_KEY, v);
          setPicked(v);
        }}
      >
        <SelectTrigger className="w-32 shrink-0 sm:w-40" aria-label="Project">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {list.map((b) => (
            <SelectItem key={b.id} value={String(b.id)}>
              {b.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" disabled={!title.trim() || add.isPending} aria-label="Add task">
        <Plus />
      </Button>
    </form>
  );
}

// ------------------------------------------------------------------ settings

function SettingsDialog({ sprint, onClose }: { sprint: CurrentSprint; onClose: () => void }) {
  const update = useUpdateSprint();
  const prefs = useSprintPrefs();
  const setPrefs = useSetSprintPrefs();
  const today = todayISO();
  const [start, setStart] = useState(sprint.starts_on);
  // the sprint has to include today: start between 13 days ago and today
  const min = iso(addDays(parseISO(today), -(LENGTH - 1)));
  const valid = start >= min && start <= today;
  const startDay = WEEKDAYS[(parseISO(start).getDay() + 6) % 7];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sprint settings</DialogTitle>
          <DialogDescription>
            Sprints are two weeks long and run back to back. Next sprints start on the same weekday
            as this one.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="sprint-start">Sprint {sprint.number} starts on</Label>
          <div className="flex gap-2">
            <Input
              id="sprint-start"
              type="date"
              value={start}
              min={min}
              max={today}
              onChange={(e) => setStart(e.target.value)}
              className="flex-1"
            />
            <Button
              disabled={!valid || start === sprint.starts_on || update.isPending}
              onClick={() => update.mutate({ id: sprint.id, starts_on: start })}
            >
              Save
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {valid
              ? `${startDay} – ends ${fmtDay(iso(addDays(parseISO(start), LENGTH - 1)))}. Sprints start every other ${startDay}.`
              : "Pick a date within the last two weeks: the sprint has to include today."}
          </p>
        </div>
        <div className="grid gap-2">
          <Label>Planning day</Label>
          <Select
            value={String(prefs.data?.planning_weekday ?? 6)}
            onValueChange={(v) => setPrefs.mutate(Number(v))}
          >
            <SelectTrigger className="w-full" aria-label="Planning day">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WEEKDAYS.map((d, i) => (
                <SelectItem key={d} value={String(i)}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            On this day you get a reminder here to line up the next sprint.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ history

function HistoryDialog({ onClose }: { onClose: () => void }) {
  const sprints = useSprints();
  const max = Math.max(1, ...(sprints.data ?? []).map((s) => s.total));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Sprint history</DialogTitle>
          <DialogDescription>Done per sprint, and what moved on unfinished.</DialogDescription>
        </DialogHeader>
        {sprints.isPending ? (
          <Skeleton className="h-40" />
        ) : (
          <ul className="grid gap-3">
            {(sprints.data ?? []).map((s) => (
              <li key={s.id} className="grid gap-1.5">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="font-semibold">Sprint {s.number}</span>
                  <span className="text-xs text-muted-foreground">
                    {fmtDay(s.starts_on)} – {fmtDay(s.ends_on)}
                  </span>
                  {s.current && (
                    <span className="rounded-full bg-primary/10 px-2 text-[11px] font-medium text-primary">
                      now
                    </span>
                  )}
                  <span className="ml-auto text-xs tabular-nums">
                    <b>{s.done}</b>/{s.total} done
                    {s.carried > 0 && (
                      <span className="text-muted-foreground"> · {s.carried} carried</span>
                    )}
                  </span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-[var(--viz-empty)]">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${(s.done / max) * 100}%` }}
                  />
                  <div
                    className="h-full bg-primary/30"
                    style={{ width: `${((s.total - s.done) / max) * 100}%` }}
                  />
                </div>
                {s.goal && <p className="text-xs text-muted-foreground">{s.goal}</p>}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ view

export function SprintView() {
  const sprint = useCurrentSprint();
  const [planning, setPlanning] = useState<Target | null>(null);
  const [settings, setSettings] = useState(false);
  const [history, setHistory] = useState(false);
  const [open, setOpen] = useState<SprintTask | null>(null);
  const s = sprint.data;

  if (!s) return <Skeleton className="h-96 rounded-3xl" />;
  const lanes = LANES.map((l) => ({ ...l, tasks: s.tasks.filter((t) => t.lane === l.id) }));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section className="relative overflow-clip rounded-3xl border border-border/70 bg-card p-5 shadow-soft md:p-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full opacity-60 blur-3xl"
          style={{
            background:
              "radial-gradient(closest-side, color-mix(in oklab, var(--primary) 24%, transparent), transparent)",
          }}
        />
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-sm font-semibold text-primary-foreground">
                <Zap className="size-4" /> Sprint {s.number}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <CalendarRange className="size-4" />
                {fmtDay(s.starts_on)} – {fmtDay(s.ends_on)}
              </span>
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setHistory(true)}>
                  <History /> History
                </Button>
                <Button
                  size="icon-sm"
                  variant="outline"
                  className="size-8"
                  aria-label="Sprint settings"
                  title="Sprint settings"
                  onClick={() => setSettings(true)}
                >
                  <Settings2 />
                </Button>
                <Button size="sm" onClick={() => setPlanning("current")}>
                  <ListPlus /> Plan
                </Button>
              </span>
            </div>
            <Goal key={s.id} sprint={s} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Bar
                label="Work done"
                value={s.total ? s.done / s.total : 0}
                hint={`${s.done} / ${s.total} tasks`}
              />
              <Bar
                label="Time gone"
                value={s.day / LENGTH}
                hint={s.days_left ? `day ${s.day} · ${s.days_left} left` : "last day"}
              />
            </div>
          </div>
          <div className="grid gap-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Burndown: open tasks left</span>
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-3 rounded bg-primary" /> actual
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-0 w-3 border-t border-dashed border-muted-foreground" /> on
                  track
                </span>
              </span>
            </div>
            <Burndown sprint={s} />
          </div>
        </div>
      </section>

      {(s.planning_day || s.days_left <= 1) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3">
          <CalendarClock className="size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">
              {s.planning_day ? "Planning day" : "The sprint ends tomorrow"}: line up sprint{" "}
              {s.number + 1}
            </div>
            <div className="text-xs text-muted-foreground">
              Starts {fmtDay(s.next?.starts_on ?? iso(addDays(parseISO(s.ends_on), 1)))}
              {s.next && ` · ${s.next.total} planned`}. Unfinished tasks will move there too.
            </div>
          </div>
          <Button size="sm" onClick={() => setPlanning("next")}>
            Plan next sprint
          </Button>
        </div>
      )}

      <QuickAdd target="current" />

      {s.total === 0 ? (
        <EmptyState>
          The sprint is empty. Pick tasks from your projects for the next two weeks.{" "}
          <button
            type="button"
            className="text-primary hover:underline"
            onClick={() => setPlanning("current")}
          >
            Plan the sprint
          </button>
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {lanes.map((l) => (
            <section
              key={l.id}
              className="grid content-start gap-2 rounded-2xl bg-muted/40 p-3"
              aria-label={l.label}
            >
              <h3 className="flex items-center gap-2 px-1 text-sm font-semibold">
                {l.label}
                <span className="rounded-full bg-background px-2 text-xs font-medium text-muted-foreground tabular-nums">
                  {l.tasks.length}
                </span>
              </h3>
              <ul className="grid gap-2">
                {l.tasks.map((t) => (
                  <SprintCard key={t.id} t={t} onOpen={() => setOpen(t)} />
                ))}
                {l.tasks.length === 0 && (
                  <li className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
                    {l.id === "todo"
                      ? "Nothing waiting"
                      : l.id === "doing"
                        ? "Nothing started"
                        : "Nothing done yet"}
                  </li>
                )}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Sprints run two weeks, back to back. Unfinished tasks move to the next sprint by themselves;
        done ones stay in this sprint's history.
      </p>

      {planning && <Planner sprint={s} initial={planning} onClose={() => setPlanning(null)} />}
      {settings && <SettingsDialog sprint={s} onClose={() => setSettings(false)} />}
      {history && <HistoryDialog onClose={() => setHistory(false)} />}
      {open && <TaskDialog key={open.id} task={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
