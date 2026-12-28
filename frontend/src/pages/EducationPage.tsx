import { BadgeCheck, GraduationCap, ListPlus, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";

import type { LearningKind, LearningResource, LearningStatus } from "@/api/client";
import { useEducationStats, useResources } from "@/api/education";
import { EmptyState, PageHeader } from "@/components/common";
import { BulkAddDialog } from "@/components/education/BulkAddDialog";
import { Certifications } from "@/components/education/Certifications";
import { EducationBoard } from "@/components/education/EducationBoard";
import { EducationStatsRow, QuoteBanner } from "@/components/education/EducationHero";
import { KINDS } from "@/components/education/kinds";
import { ResourceDialog } from "@/components/education/ResourceDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Editing = { resource?: LearningResource; status?: LearningStatus } | null;

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

const TAB_KEY = "lifeos.education.tab";
type Tab = "learning" | "certs";

export function EducationPage() {
  const [tab, setTab] = useState<Tab>(() =>
    localStorage.getItem(TAB_KEY) === "certs" ? "certs" : "learning",
  );
  const pick = (t: Tab) => {
    localStorage.setItem(TAB_KEY, t);
    setTab(t);
  };
  const resources = useResources();
  const stats = useEducationStats();
  const [editing, setEditing] = useState<Editing>(null);
  const [bulk, setBulk] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [kind, setKind] = useState<LearningKind | null>(null);
  const [query, setQuery] = useState("");

  const list = useMemo(() => resources.data ?? [], [resources.data]);
  const categories = useMemo(() => {
    const count = new Map<string, number>();
    for (const r of list) if (r.category) count.set(r.category, (count.get(r.category) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [list]);
  const kinds = KINDS.filter((k) => list.some((r) => r.kind === k.value));

  const q = query.trim().toLowerCase();
  const visible = (r: LearningResource) =>
    (!category || r.category === category) &&
    (!kind || r.kind === kind) &&
    (!q || [r.title, r.platform, r.author, r.category].some((x) => x?.toLowerCase().includes(q)));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Education"
        description={
          tab === "certs"
            ? "Certifications you hold, and roadmaps to the next ones."
            : "Courses, books and everything else you're learning, with progress."
        }
        actions={
          tab === "learning" && (
            <>
              <Button variant="outline" onClick={() => setBulk(true)}>
                <ListPlus /> Paste list
              </Button>
              <Button onClick={() => setEditing({})}>
                <Plus /> Resource
              </Button>
            </>
          )
        }
      />

      <div role="tablist" aria-label="Section" className="flex w-fit gap-1 rounded-xl bg-muted p-1">
        {(
          [
            ["learning", "Learning", GraduationCap],
            ["certs", "Certifications", BadgeCheck],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => pick(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              tab === id
                ? "bg-card text-foreground shadow-soft"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {tab === "certs" ? (
        <Certifications />
      ) : (
        <>
          <QuoteBanner />

          {stats.data ? <EducationStatsRow s={stats.data} /> : <Skeleton className="h-24 w-full" />}

          {resources.isPending ? (
            <Skeleton className="h-72 w-full" />
          ) : !list.length ? (
            <EmptyState>
              Nothing here yet. Add a Udemy or KodeKloud course, a book you're reading, or a link
              you found. Own lots of courses? Use “Paste list” to drop them all into the hidden
              Library.
            </EmptyState>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      aria-label="Search resources"
                      placeholder="Search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className="pl-8"
                    />
                  </div>
                  {kinds.length > 1 &&
                    kinds.map((k) => (
                      <Chip
                        key={k.value}
                        active={kind === k.value}
                        onClick={() => setKind(kind === k.value ? null : k.value)}
                      >
                        <k.icon className="size-3.5" /> {k.label}
                      </Chip>
                    ))}
                </div>
                {categories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" aria-label="Categories">
                    <Chip active={category === null} onClick={() => setCategory(null)}>
                      All topics
                    </Chip>
                    {categories.map((c) => (
                      <Chip
                        key={c}
                        active={category === c}
                        onClick={() => setCategory(category === c ? null : c)}
                      >
                        {c}
                      </Chip>
                    ))}
                  </div>
                )}
              </div>
              <EducationBoard
                resources={list}
                visible={visible}
                onOpen={(r) => setEditing({ resource: r })}
                onAdd={(status) => setEditing({ status })}
                onBulk={() => setBulk(true)}
              />
            </>
          )}
        </>
      )}

      {bulk && <BulkAddDialog categories={categories} onClose={() => setBulk(false)} />}

      {editing && (
        <ResourceDialog
          key={editing.resource?.id ?? "new"}
          resource={editing.resource}
          status={editing.status}
          categories={categories}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
