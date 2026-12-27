import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlignLeft, CalendarDays, Check, Flag, Zap } from "lucide-react";
import type { CSSProperties } from "react";

import type { Task } from "@/api/client";
import { seriesVar } from "@/lib/colors";
import { fmtDay, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { PRIORITIES } from "./priorities";

const PRIORITY_COLOR = ["", "blue", "orange", "red"] as const;

export function TaskCardBody({
  task,
  done,
  onComplete,
  showSprint = true,
}: {
  task: Task;
  done?: boolean;
  onComplete?: () => void;
  /** Mark open tasks planned into the sprint (off inside the sprint view itself). */
  showSprint?: boolean;
}) {
  const today = todayISO();
  const overdue = !done && task.due_date !== null && task.due_date < today;
  const dueToday = !done && task.due_date === today;
  const pc = task.priority ? seriesVar(PRIORITY_COLOR[task.priority]) : undefined;
  const inSprint = showSprint && !done && task.sprint_id !== null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        {onComplete && (
          <button
            type="button"
            aria-label={done ? "Done" : "Mark as done"}
            title={done ? "Done" : "Mark as done"}
            disabled={done}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onComplete();
            }}
            className={cn(
              "mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all",
              done
                ? "border-[var(--series-green)] bg-[var(--series-green)] text-white"
                : "border-muted-foreground/40 text-transparent hover:border-[var(--series-green)] hover:text-[var(--series-green)]",
            )}
          >
            <Check className="size-3" strokeWidth={3} />
          </button>
        )}
        <span
          className={cn(
            "min-w-0 flex-1 text-sm leading-snug font-medium break-words",
            done && "text-muted-foreground line-through decoration-muted-foreground/50",
          )}
        >
          {task.title}
        </span>
      </div>
      {(task.due_date || task.priority > 0 || task.description || inSprint) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {inSprint && (
            <span
              className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary"
              title="Planned in the current sprint"
            >
              <Zap className="size-3" /> Sprint
            </span>
          )}
          {task.priority > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium"
              style={{ background: `color-mix(in oklab, ${pc} 14%, transparent)`, color: pc }}
              title={`Priority: ${PRIORITIES[task.priority].label}`}
            >
              <Flag className="size-3" />
              {PRIORITIES[task.priority].label}
            </span>
          )}
          {task.due_date && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 tabular-nums",
                overdue
                  ? "bg-destructive/10 font-medium text-destructive"
                  : dueToday
                    ? "bg-primary/10 font-medium text-primary"
                    : "bg-muted text-muted-foreground",
              )}
            >
              <CalendarDays className="size-3" />
              {dueToday ? "Today" : fmtDay(task.due_date)}
            </span>
          )}
          {task.description && (
            <AlignLeft className="size-3.5 text-muted-foreground" aria-label="Has description" />
          )}
        </div>
      )}
    </div>
  );
}

export function SortableTaskCard({
  task,
  done,
  onOpen,
  onComplete,
}: {
  task: Task;
  done: boolean;
  onOpen: (t: Task) => void;
  onComplete?: (t: Task) => void;
}) {
  const temp = task.id < 0; // optimistic, not saved yet
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: temp,
  });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => !temp && onOpen(task)}
      onKeyDown={(e) => {
        // keys inside the card (e.g. Enter on "mark as done") must not start a keyboard drag
        if (e.target !== e.currentTarget) return;
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented && !temp) onOpen(task);
      }}
      className={cn(
        "group cursor-grab touch-manipulation rounded-xl border border-border/70 bg-card p-3 shadow-soft transition-[box-shadow,border-color,opacity] duration-200 outline-none select-none hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
        isDragging && "border-dashed border-primary/40 bg-primary/5 opacity-50 shadow-none",
        temp && "opacity-60",
      )}
    >
      <div className={cn(isDragging && "invisible")}>
        <TaskCardBody
          task={task}
          done={done}
          onComplete={onComplete ? () => onComplete(task) : undefined}
        />
      </div>
    </div>
  );
}
