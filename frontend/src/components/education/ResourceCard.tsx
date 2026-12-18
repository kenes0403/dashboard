import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CheckCircle2, ExternalLink } from "lucide-react";
import type { CSSProperties } from "react";

import type { LearningResource } from "@/api/client";
import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

import { kindOf, progressLabel } from "./kinds";
import { ProgressUpdate } from "./ProgressUpdate";

export function ProgressBar({ r, className }: { r: LearningResource; className?: string }) {
  const pct = r.percent ?? 0;
  const color = r.status === "done" ? "var(--series-green)" : seriesVar(kindOf(r.kind).color);
  return (
    <div
      className={cn("h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]", className)}
      role="progressbar"
      aria-label={`${r.title} progress`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${pct}%`, background: color }}
      />
    </div>
  );
}

export function ResourceCardBody({
  r,
  interactive,
}: {
  r: LearningResource;
  interactive?: boolean;
}) {
  const kind = kindOf(r.kind);
  const Icon = kind.icon;
  const color = seriesVar(kind.color);
  const done = r.status === "done";
  const showProgress = r.status !== "backlog" || r.progress > 0;
  return (
    <div className="grid gap-2.5">
      <div className="flex items-start gap-2.5">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `color-mix(in oklab, ${color} 15%, transparent)`, color }}
          title={kind.label}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm leading-snug font-medium break-words">{r.title}</p>
          {(r.author || r.platform) && (
            <p className="truncate text-xs text-muted-foreground">
              {[r.platform, r.author].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        {r.url && interactive && (
          <a
            href={r.url}
            target="_blank"
            rel="noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Open ${r.title}`}
            title="Open"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>

      {showProgress && (
        <div className="grid gap-1">
          <ProgressBar r={r} />
          <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>{progressLabel(r)}</span>
            {done ? (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--series-green)]">
                <CheckCircle2 className="size-3" /> Done
              </span>
            ) : (
              r.percent !== null && r.unit !== "%" && <span>{Math.round(r.percent)}%</span>
            )}
          </div>
        </div>
      )}

      {(r.category || (interactive && r.status === "in_progress")) && (
        <div className="flex items-center justify-between gap-2">
          {r.category ? (
            <span className="truncate rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {r.category}
            </span>
          ) : (
            <span />
          )}
          {interactive && r.status === "in_progress" && <ProgressUpdate r={r} compact />}
        </div>
      )}
    </div>
  );
}

export function SortableResourceCard({
  r,
  onOpen,
}: {
  r: LearningResource;
  onOpen: (r: LearningResource) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: r.id,
  });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      aria-label={r.title}
      onClick={() => onOpen(r)}
      onKeyDown={(e) => {
        // only keys on the card itself: Enter/Space inside the progress popover, a link or
        // a button must not pick the card up for a keyboard drag
        if (e.target !== e.currentTarget) return;
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) onOpen(r);
      }}
      className={cn(
        "cursor-grab touch-manipulation rounded-xl border border-border/70 bg-card p-3 shadow-soft transition-[box-shadow,border-color,opacity] duration-200 outline-none select-none hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
        isDragging && "border-dashed border-primary/40 bg-primary/5 opacity-50 shadow-none",
      )}
    >
      <div className={cn(isDragging && "invisible")}>
        <ResourceCardBody r={r} interactive />
      </div>
    </div>
  );
}

/** One-line row for the library, where dozens of saved courses sit. */
export function SortableResourceRow({
  r,
  onOpen,
}: {
  r: LearningResource;
  onOpen: (r: LearningResource) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: r.id,
  });
  const kind = kindOf(r.kind);
  const color = seriesVar(kind.color);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-label={r.title}
      onClick={() => onOpen(r)}
      onKeyDown={(e) => {
        // only keys on the card itself: Enter/Space inside the progress popover, a link or
        // a button must not pick the card up for a keyboard drag
        if (e.target !== e.currentTarget) return;
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) onOpen(r);
      }}
      title={[r.title, r.platform, r.category].filter(Boolean).join(" · ")}
      className={cn(
        "flex cursor-grab touch-manipulation items-center gap-2 rounded-lg border border-border/60 bg-card px-2 py-1.5 text-sm outline-none select-none hover:border-primary/30 focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
        isDragging && "border-dashed border-primary/40 bg-primary/5 opacity-50",
      )}
    >
      <kind.icon className="size-3.5 shrink-0" style={{ color }} />
      <span className="min-w-0 flex-1 truncate">{r.title}</span>
      {r.platform && (
        <span className="max-w-20 shrink-0 truncate text-[11px] text-muted-foreground">
          {r.platform}
        </span>
      )}
    </div>
  );
}
