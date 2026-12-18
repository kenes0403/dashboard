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
import { ChevronsLeft, Library as LibraryIcon, ListPlus, Plus, Search } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import type { LearningResource, LearningStatus } from "@/api/client";
import { useMoveResource } from "@/api/education";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { COLUMNS, LIBRARY } from "./kinds";
import { ResourceCardBody, SortableResourceCard, SortableResourceRow } from "./ResourceCard";

type Items = Record<LearningStatus, LearningResource[]>;

const STATUSES: LearningStatus[] = ["shelf", ...COLUMNS.map((c) => c.status)];
const isCol = (id: UniqueIdentifier): id is LearningStatus =>
  STATUSES.includes(id as LearningStatus);

const toItems = (list: LearningResource[]): Items => ({
  shelf: list.filter((r) => r.status === "shelf"),
  backlog: list.filter((r) => r.status === "backlog"),
  in_progress: list.filter((r) => r.status === "in_progress"),
  done: list.filter((r) => r.status === "done"),
});

function findCol(items: Items, id: UniqueIdentifier): LearningStatus | undefined {
  if (isCol(id)) return id;
  return STATUSES.find((s) => items[s].some((r) => r.id === id));
}

const ACCENT: Record<LearningStatus, string> = {
  shelf: "var(--series-yellow)",
  backlog: "var(--series-blue)",
  in_progress: "var(--series-violet)",
  done: "var(--series-green)",
};

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0.4" } } }),
};

function Column({
  status,
  label,
  empty,
  all,
  shown,
  onOpen,
  onAdd,
}: {
  status: LearningStatus;
  label: string;
  empty: string;
  all: LearningResource[];
  shown: LearningResource[];
  onOpen: (r: LearningResource) => void;
  onAdd: (status: LearningStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      aria-label={label}
      className={cn(
        "flex max-h-[calc(100svh-12rem)] w-[min(19rem,82vw)] shrink-0 flex-col gap-2.5 rounded-2xl bg-muted/60 p-2.5 ring-1 ring-border/40 transition-[background-color,box-shadow] duration-200 md:w-auto md:min-w-[15rem] md:flex-1",
        isOver && "bg-accent/60 ring-primary/30",
      )}
    >
      <header className="flex items-center gap-2 px-1.5 pt-0.5">
        <span className="size-2 rounded-full" style={{ background: ACCENT[status] }} />
        <h3 className="text-sm font-semibold">{label}</h3>
        <span className="rounded-full bg-background/70 px-1.5 text-xs text-muted-foreground tabular-nums">
          {shown.length === all.length ? all.length : `${shown.length}/${all.length}`}
        </span>
      </header>
      <SortableContext items={shown.map((r) => r.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className="-mx-1 flex min-h-20 flex-1 flex-col gap-2 overflow-y-auto px-1 py-0.5"
        >
          {shown.map((r) => (
            <SortableResourceCard key={r.id} r={r} onOpen={onOpen} />
          ))}
          {!shown.length && (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
              {empty}
            </div>
          )}
        </div>
      </SortableContext>
      {status !== "done" && (
        <button
          type="button"
          onClick={() => onAdd(status)}
          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
        >
          <Plus className="size-4" /> Add resource
        </button>
      )}
    </section>
  );
}

const LIB_KEY = "lifeos.education.library";

/** The library: a hidden shelf of saved courses. Collapsed it is a slim drop target. */
function Library({
  all,
  shown,
  open,
  onToggle,
  onOpen,
  onBulk,
}: {
  all: LearningResource[];
  shown: LearningResource[];
  open: boolean;
  onToggle: () => void;
  onOpen: (r: LearningResource) => void;
  onBulk: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: LIBRARY.status });
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = needle
    ? shown.filter((r) =>
        [r.title, r.platform, r.category].some((x) => x?.toLowerCase().includes(needle)),
      )
    : shown;

  if (!open) {
    return (
      <button
        ref={setNodeRef}
        type="button"
        onClick={onToggle}
        aria-label={`Open library, ${all.length} saved`}
        title="Library: saved courses. Drop a card here to shelve it."
        className={cn(
          "flex min-h-48 w-12 shrink-0 flex-col items-center gap-3 self-stretch rounded-2xl bg-muted/60 py-3 ring-1 ring-border/40 transition-[background-color,box-shadow] duration-200 hover:bg-muted",
          isOver && "bg-accent/70 ring-2 ring-primary/40",
        )}
      >
        <LibraryIcon className="size-4" style={{ color: ACCENT.shelf }} />
        <span className="rounded-full bg-background/80 px-1.5 text-xs font-medium tabular-nums">
          {all.length}
        </span>
        <span className="text-sm font-semibold [writing-mode:vertical-rl]">Library</span>
      </button>
    );
  }

  return (
    <section
      ref={setNodeRef}
      aria-label="Library"
      className={cn(
        "animate-fade-up flex max-h-[calc(100svh-12rem)] w-[min(19rem,82vw)] shrink-0 flex-col gap-2 rounded-2xl bg-muted/60 p-2.5 ring-1 ring-border/40 transition-[background-color,box-shadow] duration-200 md:w-72",
        isOver && "bg-accent/60 ring-primary/30",
      )}
    >
      <header className="flex items-center gap-2 px-1.5 pt-0.5">
        <LibraryIcon className="size-4" style={{ color: ACCENT.shelf }} />
        <h3 className="text-sm font-semibold">Library</h3>
        <span className="rounded-full bg-background/70 px-1.5 text-xs text-muted-foreground tabular-nums">
          {all.length}
        </span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Paste a list of courses"
          title="Paste a list"
          onClick={onBulk}
        >
          <ListPlus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Hide library"
          title="Hide"
          onClick={onToggle}
        >
          <ChevronsLeft />
        </Button>
      </header>
      {all.length > 6 && (
        <div className="relative">
          <Search className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search the library"
            placeholder="Find a course"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-8 bg-card pl-7 text-sm"
          />
        </div>
      )}
      <SortableContext items={list.map((r) => r.id)} strategy={verticalListSortingStrategy}>
        <div className="-mx-1 flex min-h-20 flex-1 flex-col gap-1.5 overflow-y-auto px-1 py-0.5">
          {list.map((r) => (
            <SortableResourceRow key={r.id} r={r} onOpen={onOpen} />
          ))}
          {!list.length && (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
              {all.length
                ? "Nothing matches"
                : "Courses you own but haven't planned yet. Paste a list or drag cards here."}
            </div>
          )}
        </div>
      </SortableContext>
      <p className="px-1.5 text-[11px] text-muted-foreground">
        Drag a course onto the board to plan it.
      </p>
    </section>
  );
}

/** To learn → In progress → Done; drag cards between columns or reorder them. */
export function EducationBoard({
  resources,
  visible,
  onOpen,
  onAdd,
  onBulk,
}: {
  resources: LearningResource[];
  visible: (r: LearningResource) => boolean;
  onOpen: (r: LearningResource) => void;
  onAdd: (status: LearningStatus) => void;
  onBulk: () => void;
}) {
  const move = useMoveResource();
  const [libOpen, setLibOpen] = useState(() => localStorage.getItem(LIB_KEY) === "open");
  const toggleLib = () => {
    localStorage.setItem(LIB_KEY, libOpen ? "closed" : "open");
    setLibOpen(!libOpen);
  };
  const [items, setItems] = useState<Items>(() => toItems(resources));
  const [active, setActive] = useState<LearningResource | null>(null);
  const origin = useRef<{ col: LearningStatus; index: number } | null>(null);
  const lastOver = useRef<UniqueIdentifier | null>(null);

  // follow server state whenever we're not mid-drag (render-time sync, no effect)
  const [synced, setSynced] = useState(resources);
  if (!active && synced !== resources) {
    setSynced(resources);
    setItems(toItems(resources));
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const collision: CollisionDetection = useCallback(
    (args) => {
      const pointer = pointerWithin(args);
      const hits = pointer.length > 0 ? pointer : rectIntersection(args);
      let overId = getFirstCollision(hits, "id");
      if (overId != null) {
        if (isCol(overId) && items[overId].length) {
          const ids = new Set(items[overId].map((r) => r.id));
          const inner = closestCenter({
            ...args,
            droppableContainers: args.droppableContainers.filter((c) => ids.has(Number(c.id))),
          });
          overId = inner[0]?.id ?? overId;
        }
        lastOver.current = overId;
        return [{ id: overId }];
      }
      return lastOver.current ? [{ id: lastOver.current }] : [];
    },
    [items],
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    const col = findCol(items, active.id);
    if (!col) return;
    const index = items[col].findIndex((r) => r.id === active.id);
    origin.current = { col, index };
    setActive(items[col][index]);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const from = findCol(items, active.id);
    const to = findCol(items, over.id);
    if (!from || !to || from === to) return;
    if (to === "shelf" && !libOpen) return; // shelved on drop, see onDragEnd
    setItems((prev) => {
      const r = prev[from].find((x) => x.id === active.id);
      if (!r) return prev;
      const target = prev[to];
      // dropped on the library itself: on top, where it's easy to find again
      let index = to === "shelf" ? 0 : target.length;
      if (!isCol(over.id)) {
        const overIndex = target.findIndex((x) => x.id === over.id);
        const below =
          active.rect.current.translated &&
          active.rect.current.translated.top > over.rect.top + over.rect.height / 2;
        index = overIndex < 0 ? target.length : overIndex + (below ? 1 : 0);
      }
      return {
        ...prev,
        [from]: prev[from].filter((x) => x.id !== active.id),
        [to]: [...target.slice(0, index), { ...r, status: to }, ...target.slice(index)],
      };
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const start = origin.current;
    origin.current = null;
    setActive(null);
    if (!over || !start) return setItems(toItems(resources));
    if (over.id === "shelf" && !libOpen) {
      const from = findCol(items, active.id);
      const r = from && items[from].find((x) => x.id === active.id);
      if (!from || !r || from === "shelf") return;
      const next = {
        ...items,
        [from]: items[from].filter((x) => x.id !== active.id),
        shelf: [{ ...r, status: "shelf" as const }, ...items.shelf],
      };
      setItems(next);
      move.mutate({
        id: r.id,
        status: "shelf",
        index: 0,
        optimistic: STATUSES.flatMap((st) => next[st]),
      });
      return;
    }
    const col = findCol(items, active.id);
    if (!col) return;
    let list = items[col];
    const from = list.findIndex((r) => r.id === active.id);
    if (!isCol(over.id) && over.id !== active.id) {
      const to = list.findIndex((r) => r.id === over.id);
      if (to >= 0) list = arrayMove(list, from, to);
    }
    const index = list.findIndex((r) => r.id === active.id);
    if (col === start.col && index === start.index) return;
    const next = { ...items, [col]: list };
    setItems(next);
    move.mutate({
      id: Number(active.id),
      status: col,
      index,
      optimistic: STATUSES.flatMap((s) => next[s]),
    });
  };

  return (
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
        setItems(toItems(resources));
      }}
    >
      <div className="-mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-3 md:-mx-8 md:px-8">
        <Library
          all={items.shelf}
          shown={items.shelf.filter(visible)}
          open={libOpen}
          onToggle={toggleLib}
          onOpen={onOpen}
          onBulk={onBulk}
        />
        {COLUMNS.map((c) => (
          <Column
            key={c.status}
            {...c}
            all={items[c.status]}
            shown={items[c.status].filter(visible)}
            onOpen={onOpen}
            onAdd={onAdd}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {active && (
          <div className="scale-[1.03] rotate-[1.5deg] cursor-grabbing rounded-xl border border-primary/30 bg-card p-3 shadow-lift">
            <ResourceCardBody r={active} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
