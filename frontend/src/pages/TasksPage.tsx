import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  AlertCircle,
  ChevronLeft,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  Zap,
  LayoutGrid,
} from "lucide-react";
import { useMemo, useState } from "react";

import type { Project, Task } from "@/api/client";
import { useBoard, useBoards, useDeleteBoard } from "@/api/dashboard";
import { EmptyState, PageHeader } from "@/components/common";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";
import { SprintView } from "@/components/kanban/Sprint";
import { PRIORITIES } from "@/components/kanban/priorities";
import { ProjectDialog } from "@/components/kanban/ProjectDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { seriesVar } from "@/lib/colors";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

function ProjectMenu({
  project,
  onEdit,
  onDeleted,
}: {
  project: Project;
  onEdit: () => void;
  onDeleted?: () => void;
}) {
  const del = useDeleteBoard();
  const total = project.open_tasks + project.done_tasks;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`${project.name} menu`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil /> Rename & colour
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            const what = total ? ` and its ${total} task${total === 1 ? "" : "s"}` : "";
            if (confirm(`Delete project “${project.name}”${what}?`))
              del.mutate(project.id, { onSuccess: onDeleted });
          }}
        >
          <Trash2 /> Delete project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ------------------------------------------------------------------ projects

function ProjectTile({ p, onEdit }: { p: Project; onEdit: () => void }) {
  const total = p.open_tasks + p.done_tasks;
  const pct = total ? Math.round((p.done_tasks / total) * 100) : 0;
  const c = seriesVar(p.color);
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-card shadow-soft transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="h-2" style={{ background: c }} />
      <Link
        to="/tasks/$boardId"
        params={{ boardId: String(p.id) }}
        className="grid gap-3 p-4 pr-12 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        <span className="truncate text-base font-semibold">{p.name}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>
            <span className="font-medium text-foreground tabular-nums">{p.open_tasks}</span> open
          </span>
          <span>
            <span className="tabular-nums">{p.done_tasks}</span> done
          </span>
          {p.overdue_tasks > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-destructive">
              <AlertCircle className="size-3" /> {p.overdue_tasks} overdue
            </span>
          )}
        </span>
        <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-label={`${pct}% done`}>
          <span
            className="block h-full rounded-full transition-all"
            style={{ width: `${pct}%`, background: c }}
          />
        </span>
      </Link>
      <div className="absolute top-4 right-2 z-10">
        <ProjectMenu project={p} onEdit={onEdit} />
      </div>
    </div>
  );
}

const VIEW_KEY = "lifeos.projects.view";
type View = "sprint" | "projects";

export function ProjectsPage() {
  const boards = useBoards();
  const navigate = useNavigate();
  const [view, setView] = useState<View>(() =>
    localStorage.getItem(VIEW_KEY) === "projects" ? "projects" : "sprint",
  );
  const pick = (v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setView(v);
  };
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const list = boards.data ?? [];
  const open = list.reduce((n, p) => n + p.open_tasks, 0);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Projects"
        description={
          list.length
            ? `${list.length} project${list.length === 1 ? "" : "s"} · ${open} open tasks`
            : undefined
        }
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New project
          </Button>
        }
      />
      <div role="tablist" aria-label="View" className="flex w-fit gap-1 rounded-xl bg-muted p-1">
        {(
          [
            ["sprint", "Sprint", Zap],
            ["projects", "Projects", LayoutGrid],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => pick(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              view === id
                ? "bg-card text-foreground shadow-soft"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      {view === "sprint" ? (
        <SprintView />
      ) : boards.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((p) => (
            <ProjectTile key={p.id} p={p} onEdit={() => setEditing(p)} />
          ))}
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex min-h-32 items-center justify-center gap-2 rounded-2xl border border-dashed border-border text-sm text-muted-foreground transition hover:border-primary/40 hover:bg-muted/40 hover:text-foreground"
          >
            <Plus className="size-4" /> New project
          </button>
        </div>
      )}
      <ProjectDialog
        key={`new-${creating}`}
        open={creating}
        onOpenChange={setCreating}
        count={list.length}
        onCreated={(id) => navigate({ to: "/tasks/$boardId", params: { boardId: String(id) } })}
      />
      {editing && (
        <ProjectDialog
          key={`edit-${editing.id}`}
          open
          project={editing}
          onOpenChange={(v) => !v && setEditing(null)}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one board

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        on
          ? "border-primary/40 bg-primary/10 text-primary"
          : "border-border bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function BoardPage() {
  const { boardId } = useParams({ from: "/tasks/$boardId" });
  const id = Number(boardId);
  const navigate = useNavigate();
  const boards = useBoards();
  const board = useBoard(id);
  const project = boards.data?.find((b) => b.id === id);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState<number | null>(null);

  const all = useMemo(() => board.data?.columns.flatMap((c) => c.tasks ?? []) ?? [], [board.data]);
  const doneIds = new Set(board.data?.columns.filter((c) => c.is_done).map((c) => c.id));
  const open = all.filter((t) => !doneIds.has(t.column_id));
  const today = todayISO();
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length;

  const q = query.trim().toLowerCase();
  const visible = (t: Task) =>
    (priority === null || t.priority === priority) &&
    (!q || t.title.toLowerCase().includes(q) || (t.description ?? "").toLowerCase().includes(q));
  const filtering = !!(q || priority !== null);

  if (board.isError) {
    return (
      <EmptyState>
        This project does not exist any more.{" "}
        <Link to="/tasks" className="text-primary hover:underline">
          All projects
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link
          to="/tasks"
          className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-3.5" /> Projects
        </Link>
        <PageHeader
          title={board.data?.name ?? project?.name ?? "Project"}
          description={
            board.data ? (
              <span className="inline-flex items-center gap-2">
                {project && (
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: seriesVar(project.color) }}
                  />
                )}
                {open.length} open
                {overdue > 0 && <span className="text-destructive">· {overdue} overdue</span>}
                <span>· {all.length - open.length} done</span>
              </span>
            ) : undefined
          }
          actions={
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tasks"
                  aria-label="Search tasks"
                  className="w-56 bg-card pl-9"
                />
              </div>
              {project && (
                <ProjectMenu
                  project={project}
                  onEdit={() => setEditing(true)}
                  onDeleted={() => navigate({ to: "/tasks" })}
                />
              )}
            </>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
        {[...PRIORITIES.slice(1)].reverse().map((p) => (
          <Chip
            key={p.value}
            on={priority === p.value}
            onClick={() => setPriority(priority === p.value ? null : p.value)}
          >
            {p.label}
          </Chip>
        ))}
        {filtering && (
          <button
            type="button"
            className="ml-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              setQuery("");
              setPriority(null);
            }}
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      {board.data ? (
        <KanbanBoard key={board.data.id} board={board.data} visible={visible} />
      ) : (
        <div className="flex gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-72 w-[19rem] shrink-0 rounded-2xl" />
          ))}
        </div>
      )}
      {editing && project && (
        <ProjectDialog open project={project} onOpenChange={(v) => !v && setEditing(false)} />
      )}
    </div>
  );
}
