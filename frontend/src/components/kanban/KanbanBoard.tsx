import {
  closestCenter,
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  getFirstCollision,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CheckCircle2, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import type { BoardDetail, Column, Task } from "@/api/client";
import {
  useCreateColumn,
  useCreateTask,
  useDeleteColumn,
  useMoveTask,
  useUpdateColumn,
} from "@/api/dashboard";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { SortableTaskCard, TaskCardBody } from "./TaskCard";
import { TaskDialog } from "./TaskDialog";

type Items = Record<number, Task[]>; // column id -> ordered tasks

const colKey = (id: number) => `col-${id}`;
const isColKey = (id: UniqueIdentifier): id is string =>
  typeof id === "string" && id.startsWith("col-");
const colIdOf = (key: string) => Number(key.slice(4));

const toItems = (board: BoardDetail): Items =>
  Object.fromEntries(board.columns.map((c) => [c.id, c.tasks ?? []]));

function findColumn(items: Items, id: UniqueIdentifier): number | undefined {
  if (isColKey(id)) return colIdOf(id);
  for (const [col, tasks] of Object.entries(items)) {
    if (tasks.some((t) => t.id === id)) return Number(col);
  }
}

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.4" } } }),
};

/** Column accent: the done column is green, the others follow the palette. */
const ACCENTS = ["violet", "blue", "orange", "magenta", "aqua", "yellow"];
const accent = (c: Column, i: number) =>
  `var(--series-${c.is_done ? "green" : ACCENTS[i % ACCENTS.length]})`;

function Composer({ boardId, columnId }: { boardId: number; columnId: number }) {
  const create = useCreateTask(boardId);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const t = title.trim();
    if (!t) return;
    create.mutate({ column_id: columnId, title: t });
    setTitle("");
  };
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
      >
        <Plus className="size-4" /> Add task
      </button>
    );
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      setOpen(false);
      setTitle("");
    }
  };
  return (
    <form onSubmit={submit} className="animate-fade-up grid gap-2">
      <Textarea
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => !title.trim() && setOpen(false)}
        placeholder="What needs doing? Enter to add"
        aria-label="New task"
        className="min-h-0 resize-none rounded-xl bg-card text-sm shadow-soft"
      />
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" disabled={!title.trim()}>
          Add
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Cancel"
          onClick={() => {
            setOpen(false);
            setTitle("");
          }}
        >
          <X />
        </Button>
      </div>
    </form>
  );
}

function ColumnHeader({
  boardId,
  column,
  index,
  count,
}: {
  boardId: number;
  column: Column;
  index: number;
  count: number;
}) {
  const update = useUpdateColumn(boardId);
  const del = useDeleteColumn(boardId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(column.name);
  const overLimit = column.wip_limit !== null && count > column.wip_limit;
  const save = () => {
    setEditing(false);
    const n = name.trim();
    if (n && n !== column.name) update.mutate({ id: column.id, patch: { name: n } });
    else setName(column.name);
  };
  return (
    <header className="flex items-center gap-2 px-1.5">
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: accent(column, index) }}
      />
      {editing ? (
        <Input
          autoFocus
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setName(column.name);
              setEditing(false);
            }
          }}
          className="h-7 px-2 text-sm font-semibold"
        />
      ) : (
        <h2
          className="min-w-0 truncate text-sm font-semibold"
          onDoubleClick={() => setEditing(true)}
          title="Double-click to rename"
        >
          {column.name}
        </h2>
      )}
      <span
        className={cn(
          "rounded-full bg-background/70 px-2 py-px text-xs font-medium text-muted-foreground tabular-nums",
          overLimit && "bg-destructive/10 text-destructive",
        )}
        title={column.wip_limit !== null ? `WIP limit ${column.wip_limit}` : undefined}
      >
        {count}
        {column.wip_limit !== null && `/${column.wip_limit}`}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label="Column menu">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem
            checked={column.is_done}
            onCheckedChange={(v) => update.mutate({ id: column.id, patch: { is_done: v } })}
          >
            Tasks here are done
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem
            onSelect={() => {
              const v = prompt("WIP limit (empty for none)", String(column.wip_limit ?? ""));
              if (v === null) return;
              const n = parseInt(v, 10);
              update.mutate({ id: column.id, patch: { wip_limit: n > 0 ? n : null } });
            }}
          >
            WIP limit…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={count > 0}
            onSelect={() => confirm(`Delete column “${column.name}”?`) && del.mutate(column.id)}
          >
            <Trash2 /> {count > 0 ? "Delete (move tasks out first)" : "Delete column"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

function KanbanColumn({
  boardId,
  column,
  index,
  tasks,
  visible,
  onOpen,
  onComplete,
}: {
  boardId: number;
  column: Column;
  index: number;
  tasks: Task[];
  visible: (t: Task) => boolean;
  onOpen: (t: Task) => void;
  onComplete: ((t: Task) => void) | undefined;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: colKey(column.id) });
  const shown = tasks.filter(visible);
  return (
    <section
      aria-label={column.name}
      className={cn(
        "flex max-h-[calc(100svh-19rem)] w-[min(19rem,82vw)] shrink-0 flex-col gap-2.5 rounded-2xl bg-muted/60 p-2.5 ring-1 ring-border/40 transition-[background-color,box-shadow] duration-200 md:w-auto md:max-w-[24rem] md:min-w-[15rem] md:flex-1",
        isOver && "bg-accent/60 ring-primary/30",
      )}
    >
      <ColumnHeader boardId={boardId} column={column} index={index} count={tasks.length} />
      <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className="-mx-1 flex min-h-20 flex-1 flex-col gap-2 overflow-y-auto px-1 py-0.5"
        >
          {shown.map((t) => (
            <SortableTaskCard
              key={t.id}
              task={t}
              done={column.is_done}
              onOpen={onOpen}
              onComplete={column.is_done ? undefined : onComplete}
            />
          ))}
          {!shown.length && (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border py-6 text-xs text-muted-foreground">
              {column.is_done ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="size-3.5" /> Finished tasks land here
                </span>
              ) : (
                "Drop tasks here"
              )}
            </div>
          )}
        </div>
      </SortableContext>
      <Composer boardId={boardId} columnId={column.id} />
    </section>
  );
}

function AddColumn({ boardId }: { boardId: number }) {
  const create = useCreateColumn(boardId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 w-[min(19rem,82vw)] shrink-0 items-center gap-2 rounded-2xl border border-dashed border-border px-4 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:bg-muted/40 hover:text-foreground md:w-11 md:justify-center md:px-0"
        title="Add column"
        aria-label="Add column"
      >
        <Plus className="size-4" /> <span className="md:hidden">Add column</span>
      </button>
    );
  }
  return (
    <form
      className="flex w-[min(19rem,82vw)] shrink-0 gap-2 self-start rounded-2xl bg-muted/60 p-2.5 md:w-[19rem]"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        create.mutate(name.trim(), {
          onSuccess: () => {
            setName("");
            setOpen(false);
          },
        });
      }}
    >
      <Input
        autoFocus
        value={name}
        maxLength={100}
        placeholder="Column name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        onBlur={() => !name.trim() && setOpen(false)}
        className="h-8 bg-card"
      />
      <Button type="submit" size="sm" disabled={create.isPending}>
        Add
      </Button>
    </form>
  );
}

export function KanbanBoard({
  board,
  visible,
}: {
  board: BoardDetail;
  visible: (t: Task) => boolean;
}) {
  const move = useMoveTask();
  const [items, setItems] = useState<Items>(() => toItems(board));
  const [active, setActive] = useState<Task | null>(null);
  const [open, setOpen] = useState<Task | null>(null);
  const origin = useRef<{ column: number; index: number } | null>(null);
  const lastOver = useRef<UniqueIdentifier | null>(null);
  const justMoved = useRef(false);

  // follow server state whenever we're not mid-drag (render-time sync, no effect)
  const [syncedBoard, setSyncedBoard] = useState(board);
  if (!active && syncedBoard !== board) {
    setSyncedBoard(board);
    setItems(toItems(board));
  }

  useEffect(() => {
    requestAnimationFrame(() => {
      justMoved.current = false;
    });
  }, [items]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // multiple containers: pointer first, then the closest card inside the hovered column
  const collision: CollisionDetection = useCallback(
    (args) => {
      const pointer = pointerWithin(args);
      const hits = pointer.length > 0 ? pointer : rectIntersection(args);
      let overId = getFirstCollision(hits, "id");
      if (overId != null) {
        if (isColKey(overId)) {
          const tasks = items[colIdOf(overId)] ?? [];
          if (tasks.length) {
            const inner = closestCenter({
              ...args,
              droppableContainers: args.droppableContainers.filter(
                (c) => c.id !== overId && tasks.some((t) => t.id === c.id),
              ),
            });
            overId = inner[0]?.id ?? overId;
          }
        }
        lastOver.current = overId;
        return [{ id: overId }];
      }
      if (justMoved.current && active) lastOver.current = active.id;
      return lastOver.current ? [{ id: lastOver.current }] : [];
    },
    [items, active],
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    const col = findColumn(items, active.id);
    if (col === undefined) return;
    const index = items[col].findIndex((t) => t.id === active.id);
    origin.current = { column: col, index };
    setActive(items[col][index]);
  };

  // move the card between columns live, so the target column makes room for it
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const from = findColumn(items, active.id);
    const to = findColumn(items, over.id);
    if (from === undefined || to === undefined || from === to) return;
    setItems((prev) => {
      const task = prev[from].find((t) => t.id === active.id);
      if (!task) return prev;
      const target = prev[to];
      let index = target.length;
      if (!isColKey(over.id)) {
        const overIndex = target.findIndex((t) => t.id === over.id);
        const below =
          over.rect &&
          active.rect.current.translated &&
          active.rect.current.translated.top > over.rect.top + over.rect.height / 2;
        index = overIndex < 0 ? target.length : overIndex + (below ? 1 : 0);
      }
      justMoved.current = true;
      return {
        ...prev,
        [from]: prev[from].filter((t) => t.id !== active.id),
        [to]: [...target.slice(0, index), { ...task, column_id: to }, ...target.slice(index)],
      };
    });
  };

  const persist = (taskId: number, col: number, list: Task[], next: Items) => {
    const index = list.findIndex((t) => t.id === taskId);
    move.mutate({
      boardId: board.id,
      taskId,
      columnId: col,
      afterTaskId: list[index - 1]?.id ?? null,
      beforeTaskId: list[index + 1]?.id ?? null,
      optimistic: {
        ...board,
        columns: board.columns.map((c) => ({ ...c, tasks: next[c.id] ?? [] })),
      },
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const start = origin.current;
    origin.current = null;
    setActive(null);
    if (!over || !start) return setItems(toItems(board));

    const col = findColumn(items, active.id);
    if (col === undefined) return;
    let list = items[col];
    const from = list.findIndex((t) => t.id === active.id);
    if (!isColKey(over.id) && over.id !== active.id) {
      const to = list.findIndex((t) => t.id === over.id);
      if (to >= 0) list = arrayMove(list, from, to);
    }
    const index = list.findIndex((t) => t.id === active.id);
    if (col === start.column && index === start.index) return; // dropped where it was

    const next = { ...items, [col]: list };
    setItems(next);
    persist(Number(active.id), col, list, next);
  };

  const doneCol = board.columns.find((c) => c.is_done);
  const complete = doneCol
    ? (task: Task) => {
        const from = findColumn(items, task.id);
        if (from === undefined || from === doneCol.id) return;
        const list = [...(items[doneCol.id] ?? []), { ...task, column_id: doneCol.id }];
        const next = {
          ...items,
          [from]: items[from].filter((t) => t.id !== task.id),
          [doneCol.id]: list,
        };
        setItems(next);
        persist(task.id, doneCol.id, list, next);
      }
    : undefined;

  const doneColumns = new Set(board.columns.filter((c) => c.is_done).map((c) => c.id));

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          origin.current = null;
          setActive(null);
          setItems(toItems(board));
        }}
      >
        <div className="-mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-3 md:-mx-8 md:px-8">
          {board.columns.map((c, i) => (
            <KanbanColumn
              key={c.id}
              boardId={board.id}
              column={c}
              index={i}
              tasks={items[c.id] ?? []}
              visible={visible}
              onOpen={setOpen}
              onComplete={complete}
            />
          ))}
          <AddColumn boardId={board.id} />
        </div>
        <DragOverlay dropAnimation={dropAnimation}>
          {active && (
            <div className="scale-[1.03] rotate-[1.5deg] cursor-grabbing rounded-xl border border-primary/30 bg-card p-3 shadow-lift transition-transform">
              <TaskCardBody task={active} done={doneColumns.has(active.column_id)} />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {open && <TaskDialog key={open.id} task={open} onClose={() => setOpen(null)} />}
    </>
  );
}
