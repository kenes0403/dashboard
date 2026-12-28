import {
  Award,
  BadgeCheck,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FlaskConical,
  GraduationCap,
  ListChecks,
  Map as MapIcon,
  MonitorPlay,
  Plus,
  Route,
  Target,
  Timer,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import { useState } from "react";

import type { Cert, CertPath, CertStep, CertTemplate } from "@/api/client";
import {
  useAddStep,
  useApplyTemplate,
  useCertBoard,
  useCertTemplates,
  useCreatePath,
  useDeletePath,
  useDeleteStep,
  useOrderPath,
  useUpdateStep,
} from "@/api/certs";
import { EmptyState, StatTile } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { seriesVar } from "@/lib/colors";
import { fromISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { CertDialog } from "./CertDialog";

/** Dates with the year: certifications span years. */
const fmtDay = (d: string) => format(fromISO(d), "MMM d, yyyy");

const STEP_ICONS: Record<CertStep["kind"], LucideIcon> = {
  course: GraduationCap,
  mock: ListChecks,
  simulator: MonitorPlay,
  practice: Target,
  lab: FlaskConical,
  book: BookOpen,
  exam: Award,
  other: Check,
};

const STATE: Record<Cert["state"], { label: string; cls: string }> = {
  planned: { label: "Planned", cls: "bg-muted text-muted-foreground" },
  preparing: {
    label: "Preparing",
    cls: "bg-[color-mix(in_oklab,var(--series-blue)_15%,transparent)] text-[var(--series-blue)]",
  },
  active: {
    label: "Active",
    cls: "bg-[color-mix(in_oklab,var(--series-green)_16%,transparent)] text-[var(--series-green)]",
  },
  expiring: {
    label: "Expiring soon",
    cls: "bg-[color-mix(in_oklab,var(--series-orange)_16%,transparent)] text-[var(--series-orange)]",
  },
  expired: {
    label: "Expired",
    cls: "bg-[color-mix(in_oklab,var(--series-red)_14%,transparent)] text-[var(--series-red)]",
  },
};

function StatePill({ c }: { c: Cert }) {
  const s = STATE[c.state];
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls)}>{s.label}</span>
  );
}

/** The badge picture if there is one, else a shield with the exam code in its colour. */
export function CertBadge({ c, className }: { c: Cert; className?: string }) {
  const valid = c.state === "active" || c.state === "expiring";
  if (c.image_url)
    return (
      <img
        src={c.image_url}
        alt=""
        className={cn(
          "size-14 shrink-0 object-contain",
          !valid && "opacity-60 grayscale",
          className,
        )}
      />
    );
  const color = seriesVar(c.color);
  const label = (c.code ?? c.name).replace(/-C\d+$/, "").slice(0, 6);
  return (
    <span
      className={cn("relative inline-flex size-14 shrink-0 items-center justify-center", className)}
      aria-hidden
    >
      <svg viewBox="0 0 56 64" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id={`cb-${c.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={valid ? 1 : 0.35} />
            <stop
              offset="100%"
              stopColor={`color-mix(in oklab, ${color} 60%, black)`}
              stopOpacity={valid ? 1 : 0.35}
            />
          </linearGradient>
        </defs>
        <path
          d="M28 2 L52 11 V32 C52 47 41 57 28 62 C15 57 4 47 4 32 V11 Z"
          fill={valid ? `url(#cb-${c.id})` : "var(--viz-empty)"}
          stroke={valid ? "rgba(255,255,255,0.5)" : color}
          strokeOpacity={valid ? 1 : 0.6}
          strokeWidth="2"
          strokeDasharray={c.state === "planned" ? "4 3" : undefined}
        />
      </svg>
      <span
        className={cn(
          "relative text-[11px] leading-none font-extrabold tracking-tight",
          valid ? "text-white" : "text-muted-foreground",
        )}
        style={valid ? undefined : { color }}
      >
        {label}
      </span>
    </span>
  );
}

// ------------------------------------------------------------------ roadmap

function Steps({ c }: { c: Cert }) {
  const update = useUpdateStep();
  const remove = useDeleteStep();
  const add = useAddStep();
  const [title, setTitle] = useState("");
  const next = c.steps.find((s) => !s.done)?.id;
  return (
    <div className="grid gap-1 pt-1">
      <ol className="grid">
        {c.steps.map((s, i) => {
          const Icon = STEP_ICONS[s.kind] ?? Check;
          return (
            <li key={s.id} className="group/step relative flex items-center gap-2 py-1 pl-1">
              {i < c.steps.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-7 left-[15px] h-[calc(100%-16px)] w-0.5 rounded",
                    s.done ? "bg-[var(--series-green)]" : "bg-border",
                  )}
                />
              )}
              <button
                type="button"
                aria-pressed={s.done}
                aria-label={`${s.title}: ${s.done ? "done, tap to undo" : "mark done"}`}
                onClick={() => update.mutate({ id: s.id, done: !s.done })}
                className={cn(
                  "relative flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                  s.done
                    ? "border-[var(--series-green)] bg-[var(--series-green)] text-white"
                    : s.id === next
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground",
                )}
              >
                {s.done ? (
                  <Check className="size-4" strokeWidth={3} />
                ) : (
                  <Icon className="size-3.5" />
                )}
              </button>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block text-sm",
                    s.done && "text-muted-foreground line-through",
                    s.id === next && "font-medium",
                  )}
                >
                  {s.title}
                  {s.url && (
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1.5 inline-flex align-middle text-muted-foreground hover:text-foreground"
                      aria-label={`Open ${s.title}`}
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </span>
                {s.id === next && <span className="text-[11px] text-primary">Next step</span>}
                {s.done && s.done_on && (
                  <span className="text-[11px] text-muted-foreground">{fmtDay(s.done_on)}</span>
                )}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete step ${s.title}`}
                className="[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/step:opacity-100"
                onClick={() => remove.mutate(s.id)}
              >
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ol>
      <form
        className="flex gap-2 pl-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          add.mutate({ certId: c.id, title: title.trim() }, { onSuccess: () => setTitle("") });
        }}
      >
        <Input
          value={title}
          maxLength={300}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a step, e.g. Udemy practice tests"
          className="h-8 text-sm"
        />
        <Button type="submit" size="sm" variant="outline" disabled={!title.trim()} className="h-8">
          <Plus /> Step
        </Button>
      </form>
    </div>
  );
}

function RoadmapCert({
  c,
  index,
  first,
  last,
  onMove,
  onEdit,
}: {
  c: Cert;
  index: number;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
  onEdit: () => void;
}) {
  const valid = c.state === "active" || c.state === "expiring";
  const [open, setOpen] = useState(c.state === "preparing");
  const total = c.steps.length;
  return (
    <li className="relative grid gap-2 rounded-2xl border bg-card p-3">
      <div className="flex items-center gap-3">
        <span className="w-4 text-center text-xs font-semibold text-muted-foreground tabular-nums">
          {index + 1}
        </span>
        <button type="button" onClick={onEdit} className="shrink-0" aria-label={`Edit ${c.name}`}>
          <CertBadge c={c} className="size-12" />
        </button>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="grid min-w-0 flex-1 gap-1 text-left"
          aria-expanded={open}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{c.code ?? c.name}</span>
            <StatePill c={c} />
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {c.code && c.name !== c.code ? c.name : c.issuer}
          </span>
          {!valid && total > 0 && (
            <span className="flex items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--viz-empty)]">
                <span
                  className="block h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${(c.steps_done / total) * 100}%` }}
                />
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {c.steps_done}/{total}
              </span>
            </span>
          )}
          {valid && c.passed_on && (
            <span className="text-[11px] text-muted-foreground">
              Passed {fmtDay(c.passed_on)}
              {c.expires_on && ` · valid until ${fmtDay(c.expires_on)}`}
            </span>
          )}
          {!valid && c.target_date && (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <CalendarClock className="size-3" /> Exam {fmtDay(c.target_date)}
              {c.days_left !== null && c.days_left >= 0 && ` · in ${c.days_left} days`}
            </span>
          )}
        </button>
        <span className="flex flex-col">
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={first}
            aria-label={`Move ${c.code ?? c.name} up`}
            onClick={() => onMove(-1)}
          >
            <ChevronUp />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={last}
            aria-label={`Move ${c.code ?? c.name} down`}
            onClick={() => onMove(1)}
          >
            <ChevronDown />
          </Button>
        </span>
      </div>
      {open && !valid && <Steps c={c} />}
    </li>
  );
}

function PathCard({
  path,
  certs,
  onEdit,
  onAdd,
}: {
  path: CertPath;
  certs: Cert[];
  onEdit: (c: Cert) => void;
  onAdd: (pathId: number) => void;
}) {
  const order = useOrderPath();
  const del = useDeletePath();
  const left = path.total - path.passed;
  const move = (i: number, dir: -1 | 1) => {
    const ids = certs.map((c) => c.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    order.mutate({ pathId: path.id, ids });
  };
  return (
    <section className="grid gap-3 rounded-3xl border bg-muted/30 p-4" aria-label={path.name}>
      <div className="flex flex-wrap items-start gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ background: seriesVar(path.color) }}
        >
          <Route className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{path.name}</h3>
          <p className="text-xs text-muted-foreground">
            {path.total === 0
              ? "Add the exams in the order you'll take them."
              : left === 0
                ? "All done: every exam is valid."
                : `${path.passed} of ${path.total} passed · ${left} to go`}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => onAdd(path.id)}>
          <Plus /> Exam
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-8"
          aria-label={`Delete roadmap ${path.name}`}
          title="Delete roadmap (its certifications stay)"
          onClick={() => {
            if (confirm(`Delete the ${path.name} roadmap? Its certifications stay.`))
              del.mutate(path.id);
          }}
        >
          <Trash2 />
        </Button>
      </div>
      {path.total > 0 && (
        <div className="flex gap-1" aria-hidden>
          {certs.map((c) => (
            <span
              key={c.id}
              className="h-2 flex-1 rounded-full"
              style={{
                background:
                  c.state === "active" || c.state === "expiring"
                    ? seriesVar(path.color)
                    : c.state === "preparing"
                      ? `color-mix(in oklab, ${seriesVar(path.color)} 35%, var(--viz-empty))`
                      : "var(--viz-empty)",
              }}
            />
          ))}
        </div>
      )}
      <ol className="grid gap-2">
        {certs.map((c, i) => (
          <RoadmapCert
            key={c.id}
            c={c}
            index={i}
            first={i === 0}
            last={i === certs.length - 1}
            onMove={(d) => move(i, d)}
            onEdit={() => onEdit(c)}
          />
        ))}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------------ wall

function WallCard({ c, onEdit }: { c: Cert; onEdit: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onEdit}
        className={cn(
          "flex h-full w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left transition hover:border-primary/40",
          c.state === "expired" && "opacity-75",
        )}
      >
        <CertBadge c={c} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold">{c.code ?? c.name}</span>
            <StatePill c={c} />
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {[c.code && c.name !== c.code ? c.name : null, c.issuer].filter(Boolean).join(" · ")}
          </span>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {c.passed_on && `Issued ${fmtDay(c.passed_on)}`}
            {c.expires_on &&
              (c.state === "expired"
                ? ` · expired ${fmtDay(c.expires_on)}`
                : ` · expires ${fmtDay(c.expires_on)}${
                    c.days_left !== null && c.days_left <= 90 ? ` (${c.days_left} d)` : ""
                  }`)}
            {!c.expires_on && c.passed_on && " · no expiry"}
          </span>
        </span>
        {c.credential_url && (
          <a
            href={c.credential_url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={`Open the ${c.code ?? c.name} credential`}
          >
            <ExternalLink className="size-4" />
          </a>
        )}
      </button>
    </li>
  );
}

// ------------------------------------------------------------------ roadmap picker

function RoadmapDialog({ onClose }: { onClose: () => void }) {
  const templates = useCertTemplates();
  const apply = useApplyTemplate();
  const create = useCreatePath();
  const [name, setName] = useState("");
  const pick = (t: CertTemplate) => apply.mutate(t.key, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New roadmap</DialogTitle>
          <DialogDescription>
            Start from a ready path with exams in order and steps for each, or make your own.
            Certifications you already have join the path.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {(templates.data ?? []).map((t) => (
            <li key={t.key}>
              <button
                type="button"
                disabled={apply.isPending}
                onClick={() => pick(t)}
                className="grid w-full gap-1 rounded-xl border p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
              >
                <span className="font-semibold">{t.name}</span>
                <span className="text-xs text-muted-foreground">{t.description}</span>
                <span className="flex flex-wrap gap-1">
                  {t.certs.map((c, i) => (
                    <span
                      key={c}
                      className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium"
                    >
                      {i + 1}. {c}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate({ name: name.trim() }, { onSuccess: onClose });
          }}
        >
          <Input
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            placeholder="Or your own: e.g. Azure, Linux, Security"
          />
          <Button type="submit" disabled={!name.trim() || create.isPending}>
            Create
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ tab

type Editing = { cert?: Cert; pathId?: number | null } | null;

export function Certifications() {
  const board = useCertBoard();
  const [editing, setEditing] = useState<Editing>(null);
  const [roadmap, setRoadmap] = useState(false);
  const b = board.data;
  if (!b) return <Skeleton className="h-96 w-full" />;

  const byId = new Map(b.certs.map((c) => [c.id, c]));
  const earned = b.certs
    .filter((c) => c.status === "passed")
    .sort((x, y) => (y.passed_on ?? "").localeCompare(x.passed_on ?? ""));
  const loose = b.certs.filter((c) => c.status !== "passed" && c.path_id === null);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Active" value={b.stats.active} />
          <StatTile label="Expiring in 90 days" value={b.stats.expiring} />
          <StatTile label="Preparing" value={b.stats.preparing} />
          <StatTile label="Expired" value={b.stats.expired} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditing({})}>
          <BadgeCheck /> Add certification
        </Button>
        <Button variant="outline" onClick={() => setRoadmap(true)}>
          <MapIcon /> New roadmap
        </Button>
      </div>

      <section className="grid gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Award className="size-4" /> My certifications
          <span className="text-sm font-normal text-muted-foreground">{earned.length}</span>
        </h2>
        {earned.length === 0 ? (
          <EmptyState>
            No certifications yet. Add the ones you hold, with the date you passed and when they
            expire, or start a roadmap.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {earned.map((c) => (
              <WallCard key={c.id} c={c} onEdit={() => setEditing({ cert: c })} />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Route className="size-4" /> Roadmaps
        </h2>
        {b.paths.length === 0 ? (
          <EmptyState>
            Plan the exams you're going for in order, e.g. Kubestronaut: KCNA, KCSA, CKAD, CKA, CKS.
            Each exam gets steps: course, mock exams, killer.sh, the exam.{" "}
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setRoadmap(true)}
            >
              Start a roadmap
            </button>
          </EmptyState>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {b.paths.map((p) => (
              <PathCard
                key={p.id}
                path={p}
                certs={p.cert_ids.map((id) => byId.get(id)!).filter(Boolean)}
                onEdit={(c) => setEditing({ cert: c })}
                onAdd={(pathId) => setEditing({ pathId })}
              />
            ))}
          </div>
        )}
      </section>

      {loose.length > 0 && (
        <section className="grid gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Timer className="size-4" /> Other goals
          </h2>
          <ol className="grid gap-2 xl:grid-cols-2">
            {loose.map((c, i) => (
              <RoadmapCert
                key={c.id}
                c={c}
                index={i}
                first
                last
                onMove={() => {}}
                onEdit={() => setEditing({ cert: c })}
              />
            ))}
          </ol>
        </section>
      )}

      {roadmap && <RoadmapDialog onClose={() => setRoadmap(false)} />}
      {editing && (
        <CertDialog
          key={editing.cert?.id ?? "new"}
          cert={editing.cert}
          pathId={editing.pathId ?? null}
          paths={b.paths}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
