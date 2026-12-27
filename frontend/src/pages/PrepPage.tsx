import {
  AlertTriangle,
  BookOpenCheck,
  Briefcase,
  ChevronDown,
  Code2,
  Lightbulb,
  MessagesSquare,
  Network,
  NotebookPen,
  Play,
  RotateCcw,
  Search,
  Server,
  Activity,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { PrepLevel, PrepMark, PrepQuestion, PrepSection } from "@/api/client";
import { useMarkQuestion, usePrepBank, useSaveNotes } from "@/api/prep";
import { EmptyState, PageHeader } from "@/components/common";
import { Md } from "@/components/markdown";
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
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  devops: Server,
  sre: Activity,
  design: Network,
  coding: Code2,
  behavioral: MessagesSquare,
  hiring: Briefcase,
};
const SECTION_KEY = "lifeos.prep.section";
const ALL = "all";
type Filter = "all" | "new" | "review" | "known";

const LEVEL_STYLE: Record<PrepLevel, string> = {
  junior: "text-muted-foreground",
  mid: "text-muted-foreground",
  senior: "text-primary",
};

type Item = PrepQuestion & { topic: string };

/** Question titles may hold `inline code`. */
function Title({ text }: { text: string }) {
  return (
    <>
      {text.split(/`([^`]+)`/).map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

const countKnown = (qs: PrepQuestion[]) => qs.filter((q) => q.status === "known").length;
const questionsOf = (s: PrepSection): Item[] =>
  s.topics.flatMap((t) => t.questions.map((q) => ({ ...q, topic: t.title })));

// ------------------------------------------------------------------ bits

function Meter({ value, total, className }: { value: number; total: number; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]", className)}>
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-500"
        style={{ width: `${total ? (value / total) * 100 : 0}%` }}
      />
    </div>
  );
}

function StatusChip({ status }: { status: PrepMark | null }) {
  if (!status) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
        status === "known"
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
          : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
      )}
    >
      {status === "known" ? "Known" : "Review"}
    </span>
  );
}

function Pills<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-full border px-3 py-1 text-xs transition-colors",
            value === o.id
              ? "border-foreground bg-foreground text-background"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span className="ml-1.5 tabular-nums opacity-60">{o.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

function MarkButtons({ q, onDone }: { q: PrepQuestion; onDone?: (s: PrepMark) => void }) {
  const mark = useMarkQuestion();
  const set = (s: PrepMark) => {
    mark.mutate({ question_id: q.id, status: onDone || q.status !== s ? s : null });
    onDone?.(s);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant={q.status === "known" && !onDone ? "default" : "outline"}
        onClick={() => set("known")}
      >
        <BookOpenCheck /> {onDone ? "Got it" : "I know this"}
      </Button>
      <Button
        size="sm"
        variant={q.status === "review" && !onDone ? "default" : "outline"}
        onClick={() => set("review")}
      >
        <RotateCcw /> {onDone ? "Again later" : "Review later"}
      </Button>
    </div>
  );
}

function Notes({ q, behavioral }: { q: PrepQuestion; behavioral: boolean }) {
  const save = useSaveNotes();
  const { mutate } = save;
  const [text, setText] = useState(q.notes ?? "");
  const dirty = text.trim() !== (q.notes ?? "");
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => mutate({ question_id: q.id, notes: text }), 1200);
    return () => clearTimeout(t);
  }, [text, dirty, q.id, mutate]);
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={`notes-${q.id}`}
        className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
      >
        <NotebookPen className="size-3.5" />
        {behavioral ? "Your story (STAR)" : "Your notes"}
        <span className="ml-auto font-normal">
          {save.isPending ? "Saving…" : dirty ? "" : q.notes ? "Saved" : ""}
        </span>
      </label>
      <Textarea
        id={`notes-${q.id}`}
        rows={behavioral ? 5 : 3}
        value={text}
        placeholder={
          behavioral
            ? "Situation… Task… Action (what I did)… Result (with a number)… Lesson…"
            : "Your own answer, an example from your work, links…"
        }
        onChange={(e) => setText(e.target.value)}
        onBlur={() => dirty && save.mutate({ question_id: q.id, notes: text })}
      />
    </div>
  );
}

/** The full answer: short version first, then details, follow-ups and red flags. */
function AnswerBody({ q }: { q: PrepQuestion }) {
  return (
    <div className="grid gap-4">
      {q.short && (
        <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Lightbulb className="size-3.5" /> Say this first
          </div>
          <p className="text-sm leading-relaxed">{q.short}</p>
        </div>
      )}
      {q.answer && <Md text={q.answer} />}
      {q.follow_ups.length > 0 && (
        <div className="grid gap-1.5">
          <div className="text-xs font-semibold text-muted-foreground">Likely follow-ups</div>
          {q.follow_ups.map((f) => (
            <details
              key={f.question}
              className="group rounded-lg border bg-muted/30 px-3 py-2 text-sm [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex cursor-pointer list-none items-start gap-2 font-medium">
                <ChevronDown className="mt-0.5 size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
                <Title text={f.question} />
              </summary>
              <p className="mt-1.5 pl-6 leading-relaxed text-muted-foreground">{f.answer}</p>
            </details>
          ))}
        </div>
      )}
      {q.red_flags.length > 0 && (
        <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-destructive">
            <AlertTriangle className="size-3.5" /> Avoid
          </div>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {q.red_flags.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ q, behavioral }: { q: Item; behavioral: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li
      className={cn(
        "rounded-2xl border border-border/70 bg-card shadow-soft transition-colors",
        open && "border-primary/40",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-3 p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown
          className={cn(
            "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block leading-snug font-medium">
            <Title text={q.question} />
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{q.topic}</span>
            {q.level && <span className={cn("capitalize", LEVEL_STYLE[q.level])}>· {q.level}</span>}
            {q.notes && (
              <span className="inline-flex items-center gap-1">
                · <NotebookPen className="size-3" /> notes
              </span>
            )}
          </span>
        </span>
        <StatusChip status={q.status} />
      </button>
      {open && (
        <div className="grid gap-4 border-t px-4 py-4 sm:pl-11">
          <AnswerBody q={q} />
          <Notes q={q} behavioral={behavioral} />
          <MarkButtons q={q} />
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ practice

function Practice({
  items,
  behavioral,
  onClose,
}: {
  items: Item[];
  behavioral: boolean;
  onClose: () => void;
}) {
  // review first, then never-marked, then known; shuffled inside each group, fixed for the session
  const [deck] = useState(() => {
    const rank = (q: Item) => (q.status === "review" ? 0 : q.status === null ? 1 : 2);
    return [...items]
      .map((q) => ({ q, r: Math.random() }))
      .sort((a, b) => rank(a.q) - rank(b.q) || a.r - b.r)
      .map((x) => x.q.id);
  });
  const byId = new Map(items.map((q) => [q.id, q]));
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const [tally, setTally] = useState({ known: 0, review: 0 });
  const q = byId.get(deck[i]);
  const next = (s?: PrepMark) => {
    if (s) setTally((t) => ({ ...t, [s]: t[s] + 1 }));
    setShown(false);
    setI((n) => n + 1);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Practice</DialogTitle>
          <DialogDescription>
            Answer out loud first, then open the answer and be honest with the mark.
          </DialogDescription>
        </DialogHeader>
        <Meter value={Math.min(i, deck.length)} total={deck.length} />
        {!q ? (
          <div className="grid justify-items-center gap-3 py-8 text-center">
            <BookOpenCheck className="size-10 text-primary" />
            <div className="text-lg font-semibold">Done: {deck.length} questions</div>
            <div className="text-sm text-muted-foreground">
              {tally.known} got it · {tally.review} to review again
            </div>
            <Button onClick={onClose}>Close</Button>
          </div>
        ) : (
          <div className="grid min-w-0 gap-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {i + 1} / {deck.length}
              </span>
              <span>· {q.topic}</span>
              {q.level && <span className="capitalize">· {q.level}</span>}
              <span className="ml-auto">
                <StatusChip status={q.status} />
              </span>
            </div>
            <h3 className="text-xl leading-snug font-semibold">
              <Title text={q.question} />
            </h3>
            {shown ? (
              <>
                <AnswerBody q={q} />
                <Notes key={q.id} q={q} behavioral={behavioral} />
                <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <MarkButtons q={q} onDone={next} />
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => next()}>
                    Skip
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex gap-2">
                <Button onClick={() => setShown(true)}>Show answer</Button>
                <Button variant="ghost" onClick={() => next()}>
                  Skip
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ page

export function PrepPage() {
  const bank = usePrepBank();
  const [sectionId, setSectionId] = useState(() => localStorage.getItem(SECTION_KEY) ?? "devops");
  const [topic, setTopic] = useState<string>(ALL);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [practice, setPractice] = useState(false);

  const sections = bank.data ?? [];
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  const pickSection = (id: string) => {
    localStorage.setItem(SECTION_KEY, id);
    setSectionId(id);
    setTopic(ALL);
  };

  const inScope = useMemo(() => {
    if (!section) return [];
    return questionsOf(section).filter(
      (q) => topic === ALL || section.topics.find((t) => t.id === topic)?.title === q.topic,
    );
  }, [section, topic]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return inScope.filter(
      (q) =>
        (filter === "all" || (filter === "new" ? q.status === null : q.status === filter)) &&
        (!needle ||
          [q.question, q.short, q.answer, q.notes ?? ""].some((x) =>
            x.toLowerCase().includes(needle),
          )),
    );
  }, [inScope, filter, query]);

  const everything = sections.flatMap(questionsOf);
  const behavioral = section?.id === "behavioral";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Interview prep"
        description="Questions grouped by interview round. Answer out loud, open the answer, mark what you know."
        actions={
          <Button disabled={!inScope.length} onClick={() => setPractice(true)}>
            <Play /> Practice{inScope.length ? ` ${inScope.length}` : ""}
          </Button>
        }
      />

      {bank.isLoading || !section ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          {/* overall */}
          <div className="flex items-center gap-3 text-sm">
            <span className="text-muted-foreground">Overall</span>
            <Meter value={countKnown(everything)} total={everything.length} className="flex-1" />
            <span className="tabular-nums">
              <b>{countKnown(everything)}</b>
              <span className="text-muted-foreground"> / {everything.length} known</span>
            </span>
          </div>

          {/* sections */}
          <div
            role="tablist"
            aria-label="Section"
            className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
          >
            {sections.map((s) => {
              const Icon = ICONS[s.id] ?? BookOpenCheck;
              const qs = questionsOf(s);
              const on = s.id === section.id;
              const review = qs.filter((q) => q.status === "review").length;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => pickSection(s.id)}
                  className={cn(
                    "grid gap-2 rounded-2xl border p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on
                      ? "border-primary bg-card shadow-soft ring-1 ring-primary"
                      : "border-border/70 bg-muted/40 hover:bg-card",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-lg",
                        on
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 text-sm leading-tight font-semibold">{s.title}</span>
                  </span>
                  <Meter value={countKnown(qs)} total={qs.length} />
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {countKnown(qs)}/{qs.length} known{review ? ` · ${review} review` : ""}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-soft">
            <div>
              <h2 className="text-lg font-semibold">{section.title}</h2>
              <p className="text-sm text-muted-foreground">{section.description}</p>
            </div>
            <Pills
              label="Topic"
              value={topic}
              onChange={setTopic}
              options={[
                { id: ALL, label: "All topics", count: questionsOf(section).length },
                ...section.topics.map((t) => ({
                  id: t.id,
                  label: t.title,
                  count: t.questions.length,
                })),
              ]}
            />
            {topic !== ALL && (
              <p className="text-sm text-muted-foreground">
                {section.topics.find((t) => t.id === topic)?.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3 border-t pt-3">
              <div className="relative w-full sm:w-72">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-8"
                  placeholder="Search questions, answers, notes"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <Pills
                label="Show"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: "all", label: "All" },
                  {
                    id: "new",
                    label: "Not marked",
                    count: inScope.filter((q) => !q.status).length,
                  },
                  {
                    id: "review",
                    label: "Review",
                    count: inScope.filter((q) => q.status === "review").length,
                  },
                  { id: "known", label: "Known", count: countKnown(inScope) },
                ]}
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState>No questions match.</EmptyState>
          ) : (
            <ul className="grid gap-2.5">
              {shown.map((q) => (
                <QuestionCard key={q.id} q={q} behavioral={behavioral} />
              ))}
            </ul>
          )}
        </>
      )}

      {practice && (
        <Practice items={inScope} behavioral={behavioral} onClose={() => setPractice(false)} />
      )}
    </div>
  );
}
