import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  ExternalLink,
  FileCheck2,
  FileText,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import {
  useApplications,
  useCreateApplication,
  useDeleteApplication,
  useImportApplications,
  useStartInterview,
  useUpdateApplication,
} from "@/api/applications";
import type { Application, AppStatus, AppTrack, Habit } from "@/api/client";
import { useHabits } from "@/api/dashboard";
import { EmptyState, PageHeader, StatTile } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { daysAgoISO, fmtDay, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

const STATUSES: { id: AppStatus; label: string; cls: string }[] = [
  { id: "applied", label: "Applied", cls: "bg-muted text-muted-foreground" },
  {
    id: "interview",
    label: "Interview",
    cls: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  {
    id: "offer",
    label: "Offer",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  { id: "rejected", label: "Rejected", cls: "bg-red-500/15 text-red-700 dark:text-red-400" },
  { id: "withdrawn", label: "Withdrawn", cls: "bg-muted text-muted-foreground line-through" },
];
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.id, s])) as Record<
  AppStatus,
  (typeof STATUSES)[number]
>;

type Filter = "all" | AppStatus | "archived";

const TRACKS: { id: AppTrack; label: string; hint: string }[] = [
  { id: "devops", label: "DevOps / SRE", hint: "the main search" },
  { id: "support", label: "Support / SysAdmin", hint: "the daily batch" },
];
const TRACK = Object.fromEntries(TRACKS.map((t) => [t.id, t])) as Record<
  AppTrack,
  (typeof TRACKS)[number]
>;
const other = (t: AppTrack): AppTrack => (t === "devops" ? "support" : "devops");

/** The must-do quota counted from this track's applications, if one is set up. */
function trackQuota(habits: Habit[] | undefined, track: AppTrack): Habit | undefined {
  const sources = track === "devops" ? ["apps:devops:custom", "apps:devops"] : ["apps:support"];
  return habits?.find((h) => !h.archived && h.source && sources.includes(h.source));
}

const orNull = (v: string) => (v.trim() ? v.trim() : null);

// ------------------------------------------------------------------ dialogs

function AddDialog({
  open,
  onOpenChange,
  track,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  track: AppTrack;
}) {
  const create = useCreateApplication();
  const [f, setF] = useState({
    track,
    custom_resume: false,
    company: "",
    title: "",
    url: "",
    location: "",
    salary: "",
    applied_on: todayISO(),
    status: "applied" as AppStatus,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(
              {
                company: f.company.trim(),
                title: f.title.trim(),
                url: orNull(f.url),
                location: orNull(f.location),
                salary: orNull(f.salary),
                applied_on: f.applied_on || null,
                status: f.status,
                track: f.track,
                custom_resume: f.custom_resume,
              },
              { onSuccess: () => onOpenChange(false) },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Add application</DialogTitle>
            <DialogDescription>
              For applications outside Jobright. Status Interview or Offer also creates a prep card
              in Interviews.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="a-company">Company</Label>
              <Input
                id="a-company"
                required
                maxLength={200}
                value={f.company}
                onChange={set("company")}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-title">Job title</Label>
              <Input
                id="a-title"
                required
                maxLength={300}
                value={f.title}
                onChange={set("title")}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="a-url">Posting URL</Label>
              <Input id="a-url" type="url" maxLength={1000} value={f.url} onChange={set("url")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-loc">Location</Label>
              <Input id="a-loc" value={f.location} onChange={set("location")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-sal">Salary</Label>
              <Input id="a-sal" value={f.salary} onChange={set("salary")} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="a-date">Applied</Label>
              <Input id="a-date" type="date" value={f.applied_on} onChange={set("applied_on")} />
            </div>
            <div className="grid gap-1.5">
              <Label>Status</Label>
              <Select
                value={f.status}
                onValueChange={(v) => setF({ ...f, status: v as AppStatus })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Board</Label>
              <Select value={f.track} onValueChange={(v) => setF({ ...f, track: v as AppTrack })}>
                <SelectTrigger className="w-full" aria-label="Board">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRACKS.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Label className="flex items-center gap-2 self-end pb-2 font-normal">
              <Checkbox
                checked={f.custom_resume}
                onCheckedChange={(v) => setF({ ...f, custom_resume: v === true })}
              />
              Custom resume for this posting
            </Label>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ row

function PrepButton({ a }: { a: Application }) {
  const start = useStartInterview();
  const navigate = useNavigate();
  if (a.interview_id) {
    return (
      <Button asChild size="sm" variant="secondary">
        <Link to="/interviews" search={{ open: a.interview_id }}>
          <Sparkles /> Prep
        </Link>
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={start.isPending}
      title="Create an interview card with an AI company brief and round prep"
      onClick={() =>
        start.mutate(a.id, {
          onSuccess: (x) =>
            x.interview_id && navigate({ to: "/interviews", search: { open: x.interview_id } }),
        })
      }
    >
      {start.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Prep
    </Button>
  );
}

function Row({ a }: { a: Application }) {
  const update = useUpdateApplication();
  const del = useDeleteApplication();
  const st = STATUS[a.status];
  return (
    <tr className={cn("border-b align-top last:border-0", a.archived && "opacity-60")}>
      <td className="max-w-80 py-2.5 pr-3">
        <div className="font-medium">{a.company}</div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          {a.url ? (
            <a
              href={a.url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
            >
              <span className="line-clamp-2">{a.title}</span>
              <ExternalLink className="size-3 shrink-0" />
            </a>
          ) : (
            <span className="line-clamp-2">{a.title}</span>
          )}
        </div>
      </td>
      <td className="hidden max-w-56 py-2.5 pr-3 text-xs text-muted-foreground md:table-cell">
        <div className="line-clamp-2">{a.location}</div>
        <div className="flex flex-wrap gap-1 pt-0.5">
          {a.work_model && <span>{a.work_model}</span>}
          {a.job_closed && (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              closed
            </Badge>
          )}
        </div>
      </td>
      <td className="hidden py-2.5 pr-3 text-xs whitespace-nowrap text-muted-foreground lg:table-cell">
        {a.salary}
      </td>
      <td className="py-2.5 pr-3 text-xs whitespace-nowrap text-muted-foreground">
        {a.applied_on ? fmtDay(a.applied_on) : "—"}
      </td>
      <td className="py-2 pr-2">
        <Select
          value={a.status}
          onValueChange={(v) => update.mutate({ id: a.id, body: { status: v as AppStatus } })}
        >
          <SelectTrigger size="sm" className={cn("h-7 w-28 border-0 text-xs", st.cls)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td className="py-2">
        <div className="flex justify-end gap-0.5">
          <PrepButton a={a} />
          <Button
            size="icon"
            variant="ghost"
            className={cn("size-8", a.custom_resume ? "text-emerald-600" : "text-muted-foreground")}
            aria-pressed={a.custom_resume}
            aria-label="Custom resume"
            title={
              a.custom_resume ? "Sent with a custom resume" : "Mark: sent with a custom resume"
            }
            onClick={() => update.mutate({ id: a.id, body: { custom_resume: !a.custom_resume } })}
          >
            {a.custom_resume ? <FileCheck2 /> : <FileText />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground"
            aria-label={`Move to ${TRACK[other(a.track)].label}`}
            title={`Move to ${TRACK[other(a.track)].label}`}
            onClick={() => update.mutate({ id: a.id, body: { track: other(a.track) } })}
          >
            <ArrowLeftRight />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label={a.archived ? "Unarchive" : "Archive"}
            title={a.archived ? "Unarchive" : "Archive"}
            onClick={() => update.mutate({ id: a.id, body: { archived: !a.archived } })}
          >
            {a.archived ? <ArchiveRestore /> : <Archive />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8 text-muted-foreground hover:text-destructive"
            aria-label="Delete"
            title="Delete"
            onClick={() => {
              if (confirm(`Delete ${a.company} · ${a.title}?`)) del.mutate(a.id);
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </td>
    </tr>
  );
}

// ------------------------------------------------------------------ page

type Period = "today" | "week" | "month";
const PERIODS: Record<Period, { label: string; days: number }> = {
  today: { label: "Today", days: 1 },
  week: { label: "7 days", days: 7 },
  month: { label: "30 days", days: 30 },
};

export function ApplicationsPage() {
  const list = useApplications();
  const importCsv = useImportApplications();
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const track = useSearch({ from: "/applications" }).track ?? "devops";
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const today = todayISO();
  const habits = useHabits(today);

  const everything = useMemo(() => list.data ?? [], [list.data]);
  const all = useMemo(() => everything.filter((a) => a.track === track), [everything, track]);
  const live = all.filter((a) => !a.archived);
  const count = (s: AppStatus) => live.filter((a) => a.status === s).length;
  const [period, setPeriod] = useState<Period>("today");
  const since = period === "today" ? today : daysAgoISO(PERIODS[period].days - 1);
  const inPeriod = live.filter(
    (a) => a.applied_on && a.applied_on >= since && a.applied_on <= today,
  );
  const interviewing = count("interview") + count("offer");
  const answered = interviewing + count("rejected");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((a) => {
      if (filter === "archived" ? !a.archived : a.archived) return false;
      if (filter !== "all" && filter !== "archived" && a.status !== filter) return false;
      return (
        !needle ||
        a.company.toLowerCase().includes(needle) ||
        a.title.toLowerCase().includes(needle) ||
        (a.location ?? "").toLowerCase().includes(needle)
      );
    });
  }, [all, filter, q]);

  const filters: { id: Filter; label: string; n: number }[] = [
    { id: "all", label: "All", n: live.length },
    ...STATUSES.map((s) => ({ id: s.id as Filter, label: s.label, n: count(s.id) })),
    { id: "archived", label: "Archived", n: all.length - live.length },
  ];

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-importing the same file
    if (file) importCsv.mutate(await file.text());
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Applications"
        description="Import your Jobright export (safe to repeat: rows are matched by link). Set a status to Interview and a prep card with an AI company brief appears in Interviews."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={onFile}
            />
            <Button
              variant="outline"
              disabled={importCsv.isPending}
              onClick={() => fileRef.current?.click()}
            >
              {importCsv.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Import
              Jobright CSV
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus /> Add
            </Button>
          </>
        }
      />

      <div role="tablist" aria-label="Board" className="grid gap-3 sm:grid-cols-2">
        {TRACKS.map((t) => (
          <TrackTab
            key={t.id}
            track={t.id}
            active={t.id === track}
            apps={everything}
            today={today}
            quota={trackQuota(habits.data, t.id)}
            onClick={() =>
              navigate({ to: "/applications", search: { track: t.id }, replace: true })
            }
          />
        ))}
      </div>

      {list.isLoading ? (
        <Skeleton className="h-96" />
      ) : everything.length === 0 ? (
        <EmptyState>
          No applications yet. In Jobright open your applied jobs, export them as CSV, then click
          “Import Jobright CSV”.
        </EmptyState>
      ) : all.length === 0 ? (
        <EmptyState>
          Nothing on the {TRACK[track].label} board yet. Add one, or move an application here with
          the ⇄ button.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Applied" value={live.length} hint="not archived" />
            <StatTile
              label={
                <span className="flex items-center gap-1">
                  {(Object.keys(PERIODS) as Period[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      aria-pressed={period === p}
                      className={cn(
                        "rounded-md px-1.5 py-0.5 transition-colors hover:text-foreground",
                        period === p && "bg-muted font-medium text-foreground",
                      )}
                    >
                      {PERIODS[p].label}
                    </button>
                  ))}
                </span>
              }
              value={inPeriod.length}
              hint={
                period === "today"
                  ? "applied today"
                  : `applied in the last ${PERIODS[period].days} days`
              }
            />
            <StatTile label="Interviews" value={interviewing} hint="interview + offer" />
            <StatTile
              label="Response rate"
              value={live.length ? `${Math.round((answered / live.length) * 100)}%` : "—"}
              hint={`${answered} answered, ${count("rejected")} rejected`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5">
              {filters.map((f) => (
                <Button
                  key={f.id}
                  size="sm"
                  variant={filter === f.id ? "default" : "outline"}
                  className="rounded-full"
                  onClick={() => setFilter(f.id)}
                >
                  {f.label} <span className="tabular-nums opacity-70">{f.n}</span>
                </Button>
              ))}
            </div>
            <div className="relative ml-auto w-full sm:w-64">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Company, title, location"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState>Nothing matches.</EmptyState>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card px-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Company · role</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">Location</th>
                    <th className="hidden py-2 pr-3 font-medium lg:table-cell">Salary</th>
                    <th className="py-2 pr-3 font-medium">Applied</th>
                    <th className="py-2 pr-2 font-medium">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => (
                    <Row key={a.id} a={a} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <AddDialog
        key={`${addOpen}-${track}`}
        open={addOpen}
        onOpenChange={setAddOpen}
        track={track}
      />
    </div>
  );
}

// ------------------------------------------------------------------ board tabs

function TrackTab({
  track,
  active,
  apps,
  today,
  quota,
  onClick,
}: {
  track: AppTrack;
  active: boolean;
  apps: Application[];
  today: string;
  quota?: Habit;
  onClick: () => void;
}) {
  const t = TRACK[track];
  const mine = apps.filter((a) => a.track === track && !a.archived);
  const todayN = mine.filter((a) => a.applied_on === today).length;
  const pct = quota ? Math.min(100, (quota.count_today / quota.target) * 100) : 0;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "grid gap-2 rounded-xl border bg-card p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary ring-1 ring-primary" : "opacity-80 hover:opacity-100",
      )}
    >
      <div className="flex items-baseline gap-2">
        <span className="font-semibold">{t.label}</span>
        <span className="text-xs text-muted-foreground">{t.hint}</span>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {mine.length} total
        </span>
      </div>
      {quota ? (
        <>
          <div className="flex items-baseline gap-2 text-sm">
            <span className="font-medium tabular-nums">
              {quota.count_today}/{quota.target}
            </span>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              today · {quota.name}
            </span>
            {quota.done_today && (
              <span className="ml-auto text-xs font-medium text-emerald-600">done ✓</span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]">
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{
                width: `${pct}%`,
                background: quota.done_today ? "var(--series-aqua)" : "var(--series-violet)",
              }}
            />
          </div>
        </>
      ) : (
        <div className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground tabular-nums">{todayN}</span> today · no
          daily quota (add one in Habits)
        </div>
      )}
    </button>
  );
}
