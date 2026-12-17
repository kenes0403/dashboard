import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, ListChecks, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import {
  useAddTodo,
  useBoards,
  useClearDoneTodos,
  useDeleteTodo,
  useTodos,
  useToggleTodo,
} from "@/api/dashboard";
import { ProjectDialog } from "@/components/kanban/ProjectDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

// ------------------------------------------------------------------ to-do panel

function TodoPanel({ onClose }: { onClose: () => void }) {
  const todos = useTodos();
  const add = useAddTodo();
  const toggle = useToggleTodo();
  const del = useDeleteTodo();
  const clear = useClearDoneTodos();
  const [title, setTitle] = useState("");
  const [showDone, setShowDone] = useState(false);
  const list = todos.data ?? [];
  const open = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    add.mutate(t);
    setTitle("");
  };

  const row = (t: (typeof list)[number]) => (
    <li
      key={t.id}
      className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-muted/60"
    >
      <input
        type="checkbox"
        checked={t.done}
        onChange={() => toggle.mutate({ id: t.id, done: !t.done })}
        aria-label={t.done ? `Mark “${t.title}” as not done` : `Mark “${t.title}” as done`}
        className="size-4 shrink-0 cursor-pointer accent-[var(--series-green)]"
      />
      <span
        className={cn(
          "min-w-0 flex-1 text-sm break-words",
          t.done && "text-muted-foreground line-through",
        )}
      >
        {t.title}
      </span>
      <button
        type="button"
        aria-label={`Delete “${t.title}”`}
        onClick={() => del.mutate(t.id)}
        className="shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );

  return (
    <div
      role="dialog"
      aria-label="To-do"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="animate-fade-up absolute bottom-full left-0 mb-2 flex max-h-[min(28rem,70svh)] w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 rounded-2xl border border-border/70 bg-popover p-3 text-popover-foreground shadow-lift"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          To-do <span className="font-normal text-muted-foreground">{open.length || ""}</span>
        </h2>
        <Button variant="ghost" size="icon-xs" aria-label="Close to-do" onClick={onClose}>
          <X />
        </Button>
      </div>
      <form onSubmit={submit} className="flex gap-1.5">
        <Input
          autoFocus
          value={title}
          maxLength={300}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Quick task, Enter to add"
          aria-label="New to-do"
          className="h-8"
        />
        <Button type="submit" size="sm" disabled={!title.trim()} aria-label="Add to-do">
          <Plus />
        </Button>
      </form>
      <div className="-mx-1.5 min-h-0 overflow-y-auto">
        {todos.isPending ? null : !list.length ? (
          <p className="px-1.5 py-4 text-center text-xs text-muted-foreground">
            Nothing here. Things too small for a project board go here.
          </p>
        ) : (
          <>
            <ul>{open.map(row)}</ul>
            {done.length > 0 && (
              <div className="mt-1 border-t pt-1">
                <div className="flex items-center justify-between px-1.5">
                  <button
                    type="button"
                    onClick={() => setShowDone(!showDone)}
                    className="inline-flex items-center gap-1 py-1 text-xs text-muted-foreground hover:text-foreground"
                    aria-expanded={showDone}
                  >
                    {showDone ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronUp className="size-3.5" />
                    )}
                    Done ({done.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => clear.mutate()}
                    className="text-xs text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </button>
                </div>
                {showDone && <ul>{done.map(row)}</ul>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dock

/** Bottom bar on every page: the quick to-do list and one button per project board. */
export function ProjectDock({ hidden, onHide }: { hidden: boolean; onHide: (v: boolean) => void }) {
  const boards = useBoards();
  const todos = useTodos(!hidden);
  const [todoOpen, setTodoOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const openTodos = (todos.data ?? []).filter((t) => !t.done).length;
  const projects = boards.data ?? [];

  const position =
    "fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 left-1/2 -translate-x-1/2 md:left-[calc(50%+7.5rem)]";

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => onHide(false)}
        className="fixed right-4 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/90 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur-xl transition hover:text-foreground"
        aria-label="Show the projects dock"
      >
        <ChevronUp className="size-3.5" /> Projects
      </button>
    );
  }

  return (
    <div className={position}>
      {todoOpen && <TodoPanel onClose={() => setTodoOpen(false)} />}
      <nav
        aria-label="Projects dock"
        className="flex max-w-[calc(100vw-1.5rem)] items-center gap-1 rounded-2xl border border-border/70 bg-card/85 p-1.5 shadow-lift backdrop-blur-xl md:max-w-[calc(100vw-17rem)]"
      >
        <button
          type="button"
          onClick={() => setTodoOpen(!todoOpen)}
          aria-expanded={todoOpen}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition",
            todoOpen ? "bg-primary text-primary-foreground" : "hover:bg-muted",
          )}
        >
          <ListChecks className="size-4" />
          To-do
          {openTodos > 0 && (
            <span
              className={cn(
                "rounded-full px-1.5 text-[11px] tabular-nums",
                todoOpen ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground",
              )}
            >
              {openTodos}
            </span>
          )}
        </button>
        <span className="mx-0.5 h-6 w-px shrink-0 bg-border" />
        <div className="flex min-w-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto">
          {projects.map((p) => {
            const active = pathname === `/tasks/${p.id}`;
            return (
              <Link
                key={p.id}
                to="/tasks/$boardId"
                params={{ boardId: String(p.id) }}
                title={`${p.name}: ${p.open_tasks} open`}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition",
                  active ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: seriesVar(p.color) }}
                />
                <span className="max-w-36 truncate">{p.name}</span>
                {p.open_tasks > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">{p.open_tasks}</span>
                )}
              </Link>
            );
          })}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 rounded-xl"
          aria-label="New project"
          title="New project"
          onClick={() => setCreating(true)}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 rounded-xl text-muted-foreground"
          aria-label="Hide the dock"
          title="Hide"
          onClick={() => {
            setTodoOpen(false);
            onHide(true);
          }}
        >
          <ChevronDown />
        </Button>
      </nav>
      <ProjectDialog
        key={`dock-new-${creating}`}
        open={creating}
        onOpenChange={setCreating}
        count={projects.length}
      />
    </div>
  );
}
