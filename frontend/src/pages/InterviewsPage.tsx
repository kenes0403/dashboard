import {
  CalendarClock,
  ChevronDown,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import type {
  Interview,
  InterviewOutcome,
  InterviewRound,
  InterviewStage,
  RoundResult,
} from "@/api/client";
import {
  useAddRound,
  useCreateInterview,
  useDeleteInterview,
  useDeleteRound,
  useGenerateBrief,
  useGeneratePrep,
  useInterviews,
  useProfile,
  useSaveProfile,
  useUpdateInterview,
  useUpdateRound,
} from "@/api/interviews";
import { EmptyState, PageHeader } from "@/components/common";
import { Md } from "@/components/markdown";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const STAGES: { id: InterviewStage; label: string; round: string }[] = [
  { id: "screening", label: "Screening", round: "Recruiter screen" },
  { id: "hiring_manager", label: "Hiring manager", round: "Hiring manager interview" },
  { id: "technical", label: "Technical", round: "Technical interview" },
  { id: "behavioral", label: "Behavioral", round: "Behavioral interview" },
  { id: "final", label: "Final", round: "Final round" },
  { id: "offer", label: "Offer", round: "Offer call" },
];
const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.id, s.label])) as Record<
  InterviewStage,
  string
>;

const OUTCOMES: { id: InterviewOutcome; label: string }[] = [
  { id: "active", label: "In progress" },
  { id: "accepted", label: "Accepted" },
  { id: "rejected", label: "Rejected" },
  { id: "withdrawn", label: "Withdrawn" },
];

const RESULTS: { id: RoundResult; label: string; cls: string }[] = [
  { id: "pending", label: "Upcoming", cls: "bg-muted text-muted-foreground" },
  {
    id: "passed",
    label: "Passed",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  { id: "failed", label: "Failed", cls: "bg-red-500/15 text-red-700 dark:text-red-400" },
  { id: "cancelled", label: "Cancelled", cls: "bg-muted text-muted-foreground line-through" },
];

// ------------------------------------------------------------------ helpers

/** ISO -> value for <input type="datetime-local"> in the browser's zone. */
function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const orNull = (v: string) => (v.trim() ? v.trim() : null);

function when(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function relDay(iso: string) {
  const d = new Date(iso);
  const days = Math.round(
    (new Date(d.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) /
      86_400_000,
  );
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** The next upcoming round or next step, whichever is sooner. */
function nextUp(p: Interview): { label: string; at: string } | null {
  const now = Date.now();
  const opts: { label: string; at: string }[] = [];
  for (const r of p.rounds) {
    if (
      r.result === "pending" &&
      r.scheduled_at &&
      new Date(r.scheduled_at).getTime() > now - 3_600_000
    )
      opts.push({ label: r.title, at: r.scheduled_at });
  }
  if (p.next_step_at) opts.push({ label: p.next_step || "Next step", at: p.next_step_at });
  opts.sort((a, b) => a.at.localeCompare(b.at));
  return opts[0] ?? null;
}

function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

function AIWorking({ what }: { what: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      {what} — researching the web, usually 1–2 minutes. You can close this panel.
    </div>
  );
}

function Sources({ sources }: { sources: { url: string; title: string }[] | null | undefined }) {
  if (!sources?.length) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Sources ({sources.length})</summary>
      <ul className="mt-2 grid gap-1">
        {sources.map((s) => (
          <li key={s.url} className="truncate">
            <a href={s.url} target="_blank" rel="noreferrer noopener" className="hover:underline">
              {s.title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ------------------------------------------------------------------ dialogs

function NewInterviewDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (id: number) => void;
}) {
  const create = useCreateInterview();
  const [f, setF] = useState({
    company: "",
    role: "",
    stage: "screening" as InterviewStage,
    job_url: "",
    location: "",
    compensation: "",
    source: "",
    job_description: "",
  });
  const [research, setResearch] = useState(true);
  const set =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF({ ...f, [k]: e.target.value });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(
              {
                research,
                body: {
                  company: f.company.trim(),
                  role: f.role.trim(),
                  stage: f.stage,
                  job_url: orNull(f.job_url),
                  location: orNull(f.location),
                  compensation: orNull(f.compensation),
                  source: orNull(f.source),
                  job_description: orNull(f.job_description),
                },
              },
              {
                onSuccess: (p) => {
                  onOpenChange(false);
                  onCreated(p.id);
                },
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>New interview process</DialogTitle>
            <DialogDescription>
              A company you are interviewing with. Paste the job description: the AI uses it for the
              company brief and for prep.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company" htmlFor="n-company">
              <Input
                id="n-company"
                required
                maxLength={200}
                value={f.company}
                onChange={set("company")}
              />
            </Field>
            <Field label="Role" htmlFor="n-role">
              <Input
                id="n-role"
                required
                maxLength={200}
                placeholder="Senior DevOps Engineer"
                value={f.role}
                onChange={set("role")}
              />
            </Field>
            <Field label="Current stage">
              <Select
                value={f.stage}
                onValueChange={(v) => setF({ ...f, stage: v as InterviewStage })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAGES.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Job posting URL" htmlFor="n-url">
              <Input
                id="n-url"
                type="url"
                maxLength={1000}
                value={f.job_url}
                onChange={set("job_url")}
              />
            </Field>
            <Field label="Location" htmlFor="n-loc">
              <Input
                id="n-loc"
                placeholder="Remote / Austin, TX"
                value={f.location}
                onChange={set("location")}
              />
            </Field>
            <Field label="Compensation" htmlFor="n-comp">
              <Input
                id="n-comp"
                placeholder="$180–210k + equity"
                value={f.compensation}
                onChange={set("compensation")}
              />
            </Field>
            <Field label="Source" htmlFor="n-src" className="sm:col-span-2">
              <Input
                id="n-src"
                placeholder="Recruiter on LinkedIn, referral from…"
                value={f.source}
                onChange={set("source")}
              />
            </Field>
            <Field label="Job description" htmlFor="n-jd" className="sm:col-span-2">
              <Textarea
                id="n-jd"
                rows={6}
                value={f.job_description}
                onChange={set("job_description")}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={research} onCheckedChange={(v) => setResearch(v === true)} />
            Research the company with AI (brief: what they do, stack, news, questions to ask)
          </label>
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

function BackgroundDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const profile = useProfile();
  const save = useSaveProfile();
  const [text, setText] = useState<string | null>(null);
  const value = text ?? profile.data?.background ?? "";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>My background</DialogTitle>
          <DialogDescription>
            What the AI knows about you when it writes prep: paste your resume, key projects with
            numbers, STAR stories, what you want next. Without it, answers get [fill in] gaps.
          </DialogDescription>
        </DialogHeader>
        {profile.isLoading ? (
          <Skeleton className="h-72" />
        ) : (
          <Textarea
            rows={16}
            className="font-mono text-xs"
            value={value}
            maxLength={30_000}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">
            {value.length.toLocaleString()} / 30,000
          </span>
          <Button
            disabled={save.isPending || text === null}
            onClick={() => save.mutate(value, { onSuccess: () => onOpenChange(false) })}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ detail sheet

function OverviewTab({ p }: { p: Interview }) {
  const update = useUpdateInterview();
  const del = useDeleteInterview();
  const init = {
    role: p.role,
    job_url: p.job_url ?? "",
    location: p.location ?? "",
    compensation: p.compensation ?? "",
    source: p.source ?? "",
    contacts: p.contacts ?? "",
    next_step: p.next_step ?? "",
    next_step_at: toLocalInput(p.next_step_at),
    job_description: p.job_description ?? "",
    notes: p.notes ?? "",
  };
  const [f, setF] = useState(init);
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const set =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF({ ...f, [k]: e.target.value });

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate({
          id: p.id,
          body: {
            role: f.role.trim() || p.role,
            job_url: orNull(f.job_url),
            location: orNull(f.location),
            compensation: orNull(f.compensation),
            source: orNull(f.source),
            contacts: orNull(f.contacts),
            next_step: orNull(f.next_step),
            next_step_at: fromLocalInput(f.next_step_at),
            job_description: orNull(f.job_description),
            notes: orNull(f.notes),
          },
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Next step" htmlFor="o-next">
          <Input
            id="o-next"
            placeholder="Send availability to recruiter"
            value={f.next_step}
            onChange={set("next_step")}
          />
        </Field>
        <Field label="When" htmlFor="o-next-at">
          <Input
            id="o-next-at"
            type="datetime-local"
            value={f.next_step_at}
            onChange={set("next_step_at")}
          />
        </Field>
        <Field label="Notes" htmlFor="o-notes" className="sm:col-span-2">
          <Textarea
            id="o-notes"
            rows={6}
            placeholder="Anything: team, why they are hiring, what the recruiter said, red flags…"
            value={f.notes}
            onChange={set("notes")}
          />
        </Field>
        <Field label="Contacts" htmlFor="o-contacts" className="sm:col-span-2">
          <Textarea
            id="o-contacts"
            rows={2}
            placeholder="Recruiter: Jane Doe, jane@… · HM: …"
            value={f.contacts}
            onChange={set("contacts")}
          />
        </Field>
        <Field label="Role" htmlFor="o-role">
          <Input id="o-role" required value={f.role} onChange={set("role")} />
        </Field>
        <Field label="Job posting URL" htmlFor="o-url">
          <div className="flex gap-1">
            <Input id="o-url" type="url" value={f.job_url} onChange={set("job_url")} />
            {p.job_url && (
              <Button asChild size="icon" variant="ghost" aria-label="Open posting">
                <a href={p.job_url} target="_blank" rel="noreferrer noopener">
                  <ExternalLink />
                </a>
              </Button>
            )}
          </div>
        </Field>
        <Field label="Location" htmlFor="o-loc">
          <Input id="o-loc" value={f.location} onChange={set("location")} />
        </Field>
        <Field label="Compensation" htmlFor="o-comp">
          <Input id="o-comp" value={f.compensation} onChange={set("compensation")} />
        </Field>
        <Field label="Source" htmlFor="o-src" className="sm:col-span-2">
          <Input id="o-src" value={f.source} onChange={set("source")} />
        </Field>
        <Field label="Job description" htmlFor="o-jd" className="sm:col-span-2">
          <Textarea
            id="o-jd"
            rows={8}
            value={f.job_description}
            onChange={set("job_description")}
          />
        </Field>
      </div>
      <div className="sticky bottom-0 flex justify-between gap-2 border-t bg-background py-3">
        <Button
          type="button"
          variant="ghost"
          className="text-destructive"
          onClick={() => {
            if (confirm(`Delete ${p.company} with all rounds and notes?`)) del.mutate(p.id);
          }}
        >
          <Trash2 /> Delete
        </Button>
        <Button type="submit" disabled={!dirty || update.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}

function BriefTab({ p }: { p: Interview }) {
  const gen = useGenerateBrief();
  const runningNow = p.brief_status === "running";
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {p.brief_at
            ? `Researched ${when(p.brief_at)}`
            : "AI summary of the company from the web."}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={runningNow || gen.isPending}
          onClick={() => gen.mutate(p.id)}
        >
          {p.brief ? <RefreshCw /> : <Sparkles />} {p.brief ? "Refresh" : "Research company"}
        </Button>
      </div>
      {p.brief_status === "error" && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Could not research: {p.brief_error}
        </p>
      )}
      {runningNow && <AIWorking what="Writing the company brief" />}
      {p.brief ? (
        <>
          <Md text={p.brief} />
          <Sources sources={p.brief_sources} />
        </>
      ) : (
        !runningNow && (
          <EmptyState>
            No brief yet. It covers what they do, scale, tech stack, recent news, culture and smart
            questions to ask.
          </EmptyState>
        )
      )}
    </div>
  );
}

function RoundCard({ r, defaultOpen }: { r: InterviewRound; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const update = useUpdateRound();
  const del = useDeleteRound();
  const prep = useGeneratePrep();
  const init = {
    title: r.title,
    scheduled_at: toLocalInput(r.scheduled_at),
    duration_min: r.duration_min ? String(r.duration_min) : "",
    interviewers: r.interviewers ?? "",
    format: r.format ?? "",
    notes: r.notes ?? "",
  };
  const [f, setF] = useState(init);
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const set =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF({ ...f, [k]: e.target.value });
  const result = RESULTS.find((x) => x.id === r.result) ?? RESULTS[0];
  const prepRunning = r.prep_status === "running";

  return (
    <li className="rounded-lg border">
      <div className="flex items-start gap-2 p-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex flex-1 items-start gap-2 text-left"
        >
          <ChevronDown
            className={cn("mt-0.5 size-4 shrink-0 transition-transform", !open && "-rotate-90")}
          />
          <span className="grid gap-0.5">
            <span className="font-medium">{r.title}</span>
            <span className="text-xs text-muted-foreground">
              {STAGE_LABEL[r.stage]}
              {r.scheduled_at && ` · ${when(r.scheduled_at)}`}
              {r.duration_min && ` · ${r.duration_min} min`}
            </span>
          </span>
        </button>
        {prepRunning && <Loader2 className="mt-1 size-4 animate-spin text-muted-foreground" />}
        {r.prep && !prepRunning && (
          <Sparkles className="mt-1 size-4 text-muted-foreground" aria-label="Prep ready" />
        )}
        <Select
          value={r.result}
          onValueChange={(v) => update.mutate({ id: r.id, body: { result: v as RoundResult } })}
        >
          <SelectTrigger size="sm" className={cn("h-7 w-auto border-0 text-xs", result.cls)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RESULTS.map((x) => (
              <SelectItem key={x.id} value={x.id}>
                {x.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {open && (
        <div className="grid gap-4 border-t p-3">
          <Tabs defaultValue={r.prep || prepRunning ? "prep" : "details"}>
            <TabsList>
              <TabsTrigger value="prep">AI prep</TabsTrigger>
              <TabsTrigger value="details">Details & notes</TabsTrigger>
            </TabsList>
            <TabsContent value="prep" className="grid gap-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {r.prep_at
                    ? `Generated ${when(r.prep_at)}`
                    : "Likely questions with answers from your background, topics, questions to ask."}
                </p>
                <Button
                  size="sm"
                  variant={r.prep ? "outline" : "default"}
                  disabled={prepRunning || prep.isPending}
                  onClick={() => prep.mutate(r.id)}
                >
                  {r.prep ? <RefreshCw /> : <Sparkles />} {r.prep ? "Regenerate" : "Generate prep"}
                </Button>
              </div>
              {r.prep_status === "error" && (
                <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                  Could not generate: {r.prep_error}
                </p>
              )}
              {prepRunning && <AIWorking what="Preparing this round" />}
              {r.prep && <Md text={r.prep} />}
              <Sources sources={r.prep_sources} />
              {!r.prep && !prepRunning && (
                <p className="text-xs text-muted-foreground">
                  Tip: add interviewers, format and what the recruiter told you about this round in
                  Details first — the prep gets much more specific.
                </p>
              )}
            </TabsContent>
            <TabsContent value="details" className="pt-2">
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  update.mutate({
                    id: r.id,
                    body: {
                      title: f.title.trim() || r.title,
                      scheduled_at: fromLocalInput(f.scheduled_at),
                      duration_min: f.duration_min ? Number(f.duration_min) : null,
                      interviewers: orNull(f.interviewers),
                      format: orNull(f.format),
                      notes: orNull(f.notes),
                    },
                  });
                }}
              >
                <Field label="Title" htmlFor={`r-t-${r.id}`}>
                  <Input id={`r-t-${r.id}`} value={f.title} onChange={set("title")} />
                </Field>
                <Field label="When" htmlFor={`r-w-${r.id}`}>
                  <Input
                    id={`r-w-${r.id}`}
                    type="datetime-local"
                    value={f.scheduled_at}
                    onChange={set("scheduled_at")}
                  />
                </Field>
                <Field label="Interviewers" htmlFor={`r-i-${r.id}`}>
                  <Input
                    id={`r-i-${r.id}`}
                    placeholder="Name, title (LinkedIn)"
                    value={f.interviewers}
                    onChange={set("interviewers")}
                  />
                </Field>
                <Field label="Duration, min" htmlFor={`r-d-${r.id}`}>
                  <Input
                    id={`r-d-${r.id}`}
                    type="number"
                    min={5}
                    max={600}
                    value={f.duration_min}
                    onChange={set("duration_min")}
                  />
                </Field>
                <Field label="Format" htmlFor={`r-f-${r.id}`} className="sm:col-span-2">
                  <Input
                    id={`r-f-${r.id}`}
                    placeholder="Zoom, live troubleshooting of a broken k8s cluster"
                    value={f.format}
                    onChange={set("format")}
                  />
                </Field>
                <Field label="Notes / debrief" htmlFor={`r-n-${r.id}`} className="sm:col-span-2">
                  <Textarea
                    id={`r-n-${r.id}`}
                    rows={6}
                    placeholder="Before: what to expect. After: questions asked, how it went, follow-ups."
                    value={f.notes}
                    onChange={set("notes")}
                  />
                </Field>
                <div className="flex justify-between gap-2 sm:col-span-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    onClick={() => {
                      if (confirm(`Delete round “${r.title}”?`)) del.mutate(r.id);
                    }}
                  >
                    <Trash2 /> Delete round
                  </Button>
                  <Button type="submit" size="sm" disabled={!dirty || update.isPending}>
                    Save
                  </Button>
                </div>
              </form>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </li>
  );
}

function AddRoundForm({ p, onDone }: { p: Interview; onDone: () => void }) {
  const add = useAddRound();
  const nextStage =
    p.rounds.length === 0
      ? p.stage
      : (STAGES[Math.min(STAGES.findIndex((s) => s.id === p.stage) + 1, STAGES.length - 1)]?.id ??
        p.stage);
  const [stage, setStage] = useState<InterviewStage>(nextStage);
  const [title, setTitle] = useState("");
  const [at, setAt] = useState("");
  const [format, setFormat] = useState("");
  const [interviewers, setInterviewers] = useState("");
  const [notes, setNotes] = useState("");
  const [withPrep, setWithPrep] = useState(true);
  const defaultTitle = STAGES.find((s) => s.id === stage)?.round ?? "Interview";

  return (
    <form
      className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate(
          {
            pid: p.id,
            prep: withPrep,
            body: {
              stage,
              title: title.trim() || defaultTitle,
              scheduled_at: fromLocalInput(at),
              format: orNull(format),
              interviewers: orNull(interviewers),
              notes: orNull(notes),
            },
          },
          { onSuccess: onDone },
        );
      }}
    >
      <Field label="Stage">
        <Select value={stage} onValueChange={(v) => setStage(v as InterviewStage)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STAGES.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Title" htmlFor="ar-title">
        <Input
          id="ar-title"
          placeholder={defaultTitle}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="When" htmlFor="ar-at">
        <Input
          id="ar-at"
          type="datetime-local"
          value={at}
          onChange={(e) => setAt(e.target.value)}
        />
      </Field>
      <Field label="Interviewers" htmlFor="ar-int">
        <Input id="ar-int" value={interviewers} onChange={(e) => setInterviewers(e.target.value)} />
      </Field>
      <Field label="Format" htmlFor="ar-fmt" className="sm:col-span-2">
        <Input
          id="ar-fmt"
          placeholder="45 min Zoom, system design: CI/CD for 200 services"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
        />
      </Field>
      <Field label="What you know about it" htmlFor="ar-notes" className="sm:col-span-2">
        <Textarea id="ar-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Checkbox checked={withPrep} onCheckedChange={(v) => setWithPrep(v === true)} />
        Generate AI prep for this round
      </label>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={add.isPending}>
          Add round
        </Button>
      </div>
    </form>
  );
}

const STAGE_ORDER = Object.fromEntries(STAGES.map((s, i) => [s.id, i]));
/** Pipeline order; within a stage, by date (undated last). */
const sortRounds = (rounds: InterviewRound[]) =>
  [...rounds].sort(
    (a, b) =>
      STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
      (a.scheduled_at ?? "~").localeCompare(b.scheduled_at ?? "~") ||
      a.id - b.id,
  );

function RoundsTab({ p }: { p: Interview }) {
  const [adding, setAdding] = useState(p.rounds.length === 0);
  const upcoming = p.rounds.find((r) => r.result === "pending");
  return (
    <div className="grid gap-3">
      {adding ? (
        <AddRoundForm p={p} onDone={() => setAdding(false)} />
      ) : (
        <Button variant="outline" className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus /> Round
        </Button>
      )}
      {p.rounds.length > 0 && (
        <ul className="grid gap-2">
          {sortRounds(p.rounds).map((r) => (
            <RoundCard key={r.id} r={r} defaultOpen={r.id === upcoming?.id} />
          ))}
        </ul>
      )}
    </div>
  );
}

function InterviewSheet({ p, onClose }: { p: Interview | null; onClose: () => void }) {
  const update = useUpdateInterview();
  return (
    <Sheet open={p !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-2xl">
        {p && (
          <>
            <SheetHeader className="gap-3 border-b">
              <div className="pr-8">
                <SheetTitle className="text-lg">{p.company}</SheetTitle>
                <SheetDescription>
                  {p.role}
                  {p.location && ` · ${p.location}`}
                  {p.compensation && ` · ${p.compensation}`}
                </SheetDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Select
                  value={p.stage}
                  onValueChange={(v) =>
                    update.mutate({ id: p.id, body: { stage: v as InterviewStage } })
                  }
                >
                  <SelectTrigger size="sm" className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAGES.map((s, i) => (
                      <SelectItem key={s.id} value={s.id}>
                        {i + 1} · {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={p.outcome}
                  onValueChange={(v) =>
                    update.mutate({ id: p.id, body: { outcome: v as InterviewOutcome } })
                  }
                >
                  <SelectTrigger size="sm" className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OUTCOMES.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </SheetHeader>
            <Tabs key={p.id} defaultValue={p.rounds.length ? "rounds" : "brief"} className="p-4">
              <TabsList>
                <TabsTrigger value="rounds">Rounds ({p.rounds.length})</TabsTrigger>
                <TabsTrigger value="brief">
                  Company {p.brief_status === "running" && <Loader2 className="animate-spin" />}
                </TabsTrigger>
                <TabsTrigger value="overview">Notes & details</TabsTrigger>
              </TabsList>
              <TabsContent value="rounds" className="pt-3">
                <RoundsTab p={p} />
              </TabsContent>
              <TabsContent value="brief" className="pt-3">
                <BriefTab p={p} />
              </TabsContent>
              <TabsContent value="overview" className="pt-3">
                <OverviewTab key={p.updated_at} p={p} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------------ board

function ProcessCard({ p, onOpen }: { p: Interview; onOpen: () => void }) {
  const next = nextUp(p);
  const busy = p.brief_status === "running" || p.rounds.some((r) => r.prep_status === "running");
  const closed = p.outcome !== "active";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full gap-1.5 rounded-lg border bg-card p-3 text-left text-sm shadow-xs transition hover:border-foreground/30"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold">{p.company}</span>
        {busy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
        ) : closed ? (
          <Badge variant={p.outcome === "accepted" ? "default" : "secondary"}>
            {OUTCOMES.find((o) => o.id === p.outcome)?.label}
          </Badge>
        ) : null}
      </div>
      <span className="text-xs text-muted-foreground">{p.role}</span>
      {next && !closed && (
        <span className="flex items-center gap-1.5 text-xs">
          <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {next.label} · <span className="font-medium">{relDay(next.at)}</span>
          </span>
        </span>
      )}
      {p.rounds.length > 0 && (
        <span className="flex gap-1" aria-label="Rounds">
          {p.rounds.map((r) => (
            <span
              key={r.id}
              title={`${r.title}: ${r.result}`}
              className={cn(
                "h-1.5 flex-1 rounded-full",
                r.result === "passed"
                  ? "bg-emerald-500"
                  : r.result === "failed"
                    ? "bg-red-500"
                    : r.result === "cancelled"
                      ? "bg-muted"
                      : "bg-muted-foreground/40",
              )}
            />
          ))}
        </span>
      )}
    </button>
  );
}

export function InterviewsPage() {
  const list = useInterviews();
  const [view, setView] = useState<"active" | "closed">("active");
  const search = useSearch({ from: "/interviews" });
  const navigate = useNavigate({ from: "/interviews" });
  const [openId, setOpenIdState] = useState<number | null>(search.open ?? null);
  const setOpenId = (id: number | null) => {
    setOpenIdState(id);
    if (id === null && search.open) void navigate({ search: {}, replace: true });
  };
  const [newOpen, setNewOpen] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);

  const all = list.data ?? [];
  const active = all.filter((p) => p.outcome === "active");
  const closed = all.filter((p) => p.outcome !== "active");
  const opened = all.find((p) => p.id === openId) ?? null;

  const upcoming = useMemo(
    () =>
      active
        .map((p) => ({ p, n: nextUp(p) }))
        .filter((x): x is { p: Interview; n: { label: string; at: string } } => x.n !== null)
        .sort((a, b) => a.n.at.localeCompare(b.n.at))
        .slice(0, 5),
    [active],
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Interviews"
        description="Companies you are interviewing with, from screening to offer. Notes per round, an AI company brief, and AI prep for every stage."
        actions={
          <>
            <Button variant="outline" onClick={() => setBgOpen(true)}>
              <UserRound /> My background
            </Button>
            <Button onClick={() => setNewOpen(true)}>
              <Plus /> Company
            </Button>
          </>
        }
      />

      {upcoming.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-xs font-medium text-muted-foreground uppercase">Coming up</h2>
          <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map(({ p, n }) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(p.id)}
                  className="flex w-full items-center gap-3 rounded-md border p-2.5 text-left text-sm hover:bg-accent"
                >
                  <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">
                      {p.company} · {n.label}
                    </span>
                    <span className="text-xs text-muted-foreground">{when(n.at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex gap-1.5">
        {(["active", "closed"] as const).map((v) => (
          <Button
            key={v}
            size="sm"
            variant={view === v ? "default" : "outline"}
            className="rounded-full"
            onClick={() => setView(v)}
          >
            {v === "active" ? `In progress (${active.length})` : `Closed (${closed.length})`}
          </Button>
        ))}
      </div>

      {list.isLoading ? (
        <Skeleton className="h-72" />
      ) : view === "active" ? (
        active.length === 0 ? (
          <EmptyState>
            No active interviews. Add a company you are talking to — the AI researches it right
            away.
          </EmptyState>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4 pb-2">
            <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-3">
              {STAGES.map((s, i) => {
                const items = active.filter((p) => p.stage === s.id);
                return (
                  <section
                    key={s.id}
                    className="grid content-start gap-2 rounded-lg bg-muted/40 p-2"
                  >
                    <h2 className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                      <span>
                        {i + 1} · {s.label}
                      </span>
                      <span>{items.length || ""}</span>
                    </h2>
                    {items.map((p) => (
                      <ProcessCard key={p.id} p={p} onOpen={() => setOpenId(p.id)} />
                    ))}
                  </section>
                );
              })}
            </div>
          </div>
        )
      ) : closed.length === 0 ? (
        <EmptyState>Nothing closed yet.</EmptyState>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {closed.map((p) => (
            <ProcessCard key={p.id} p={p} onOpen={() => setOpenId(p.id)} />
          ))}
        </div>
      )}

      <InterviewSheet p={opened} onClose={() => setOpenId(null)} />
      <NewInterviewDialog
        key={String(newOpen)}
        open={newOpen}
        onOpenChange={setNewOpen}
        onCreated={setOpenId}
      />
      <BackgroundDialog key={`bg-${bgOpen}`} open={bgOpen} onOpenChange={setBgOpen} />
    </div>
  );
}
