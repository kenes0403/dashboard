import { addDays, addMinutes, format, isSameDay, isWeekend, parseISO } from "date-fns";
import { CloudUpload } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import { calColor } from "@/api/calendar";
import type { GEvent } from "@/api/client";
import { iso } from "@/lib/dates";
import { useNow } from "@/lib/useNow";
import { cn } from "@/lib/utils";

import {
  daySegments,
  fmtRange,
  minutesToDate,
  onDay,
  SNAP_MIN,
  snap,
  type Segment,
} from "./eventUtils";

const MIN_HOUR = 28; // px per hour below which the grid scrolls instead of shrinking
const DAY_MIN = 24 * 60;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Drag =
  | { kind: "create"; day: number; anchor: number; cur: number; moved: boolean }
  | {
      kind: "move" | "resize";
      ev: GEvent;
      day0: number;
      min0: number;
      dDays: number;
      dMin: number;
      moved: boolean;
    };

/** Where a dragged event lands. */
function dragged(d: Extract<Drag, { ev: GEvent }>): { start: Date; end: Date } {
  const s = parseISO(d.ev.start);
  const e = parseISO(d.ev.end);
  if (d.kind === "resize") {
    const end = addMinutes(e, d.dMin);
    return { start: s, end: end > addMinutes(s, SNAP_MIN) ? end : addMinutes(s, SNAP_MIN) };
  }
  return {
    start: addMinutes(addDays(s, d.dDays), d.dMin),
    end: addMinutes(addDays(e, d.dDays), d.dMin),
  };
}

function EventBlock({
  seg,
  px,
  off,
  active,
  past,
  canResize,
  onDown,
  onTap,
}: {
  seg: Segment;
  px: number;
  off: number;
  active: boolean;
  past: boolean;
  canResize: boolean;
  onDown: (e: PointerEvent, kind: "move" | "resize") => void;
  onTap: () => void;
}) {
  const { ev, startMin, endMin, col, cols } = seg;
  const c = calColor(ev.color);
  const routine = ev.calendar_id === "routine";
  const partner = ev.calendar_id.startsWith("partner:");
  const height = Math.max((endMin - startMin) * px - 2, 16);
  const s = parseISO(ev.start);
  const en = parseISO(ev.end);
  return (
    <div
      role="button"
      tabIndex={0}
      title={ev.title}
      onPointerDown={(e) => onDown(e, "move")}
      onClick={onTap}
      onKeyDown={(e) => e.key === "Enter" && onTap()}
      className={cn(
        "absolute overflow-hidden rounded-lg border-l-[3px] px-2 py-1 text-xs leading-tight transition-[top,height,left,width,box-shadow,opacity] duration-150 ease-out outline-none select-none hover:shadow-soft focus-visible:ring-2 focus-visible:ring-ring",
        ev.editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        active && "z-20 shadow-lift ring-1 ring-primary/40",
        past && !active && "opacity-60",
      )}
      style={{
        top: (startMin - off) * px + 1,
        height,
        left: `calc(${(col / cols) * 100}% + 2px)`,
        width: `calc(${100 / cols}% - 4px)`,
        background: partner
          ? `color-mix(in oklab, ${c} 8%, var(--card))`
          : routine
            ? `repeating-linear-gradient(135deg, color-mix(in oklab, ${c} 16%, var(--card)) 0 6px, color-mix(in oklab, ${c} 8%, var(--card)) 6px 12px)`
            : `color-mix(in oklab, ${c} 18%, var(--card))`,
        borderLeftColor: c,
        borderLeftStyle: routine ? "dashed" : "solid",
        ...(partner && {
          outline: `1px dashed color-mix(in oklab, ${c} 55%, transparent)`,
          outlineOffset: -1,
        }),
      }}
    >
      <div className="flex items-start gap-1">
        <span
          className={cn("min-w-0 flex-1 font-medium", height < 30 ? "truncate" : "line-clamp-3")}
        >
          {ev.title}
        </span>
        {ev.sync === "pending" && (
          <CloudUpload className="mt-px size-3 shrink-0 opacity-60" aria-label="Syncing" />
        )}
      </div>
      {height >= 30 && (
        <div className="mt-0.5 truncate text-[11px] text-muted-foreground tabular-nums">
          {fmtRange(s, en)}
        </div>
      )}
      {canResize && (
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
          onPointerDown={(e) => onDown(e, "resize")}
        />
      )}
    </div>
  );
}

export function TimeGrid({
  days,
  events,
  onCreate,
  onOpen,
  onMove,
  onDayClick,
  hours,
  work,
}: {
  days: Date[];
  events: GEvent[];
  /** visible hours [from, to); the grid stretches them to fill its height */
  hours: [number, number];
  /** working hours (minutes from midnight) and ISO weekdays; the rest is shaded */
  work?: { start: number; end: number; days: number[] };
  onCreate: (start: Date, end: Date, allDay: boolean) => void;
  onOpen: (e: GEvent) => void;
  onMove: (e: GEvent, start: Date, end: Date) => void;
  onDayClick?: (d: Date) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef("mouse");
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const now = useNow();
  const [h0, h1] = hours;
  const off = h0 * 60; // minute at the top of the grid
  const top = h1 * 60; // minute at the bottom

  // stretch the visible hours to the available height (scroll only below MIN_HOUR)
  const [hourPx, setHourPx] = useState(48);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fit = () => setHourPx(Math.max(MIN_HOUR, el.clientHeight / (h1 - h0)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [h0, h1]);
  const PX = hourPx / 60;

  // when it has to scroll, start near the current time
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || el.scrollHeight <= el.clientHeight) return;
    const h = new Date().getHours();
    el.scrollTop = clamp((h - 1.5 - h0) * hourPx, 0, el.scrollHeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h0, h1]);

  const point = (e: PointerEvent) => {
    const r = colsRef.current!.getBoundingClientRect();
    return {
      day: clamp(Math.floor(((e.clientX - r.left) / r.width) * days.length), 0, days.length - 1),
      min: clamp(off + (e.clientY - r.top) / PX, off, top),
    };
  };

  const startCreate = (e: PointerEvent) => {
    pointerType.current = e.pointerType;
    if (e.button !== 0 || e.pointerType === "touch") return; // touch: tap (onClick), scroll stays native
    const { day, min } = point(e);
    const slot = Math.floor(min / SNAP_MIN) * SNAP_MIN;
    colsRef.current!.setPointerCapture(e.pointerId);
    setDrag({ kind: "create", day, anchor: slot, cur: slot, moved: false });
  };

  const startEvent = (e: PointerEvent, ev: GEvent, kind: "move" | "resize") => {
    pointerType.current = e.pointerType;
    e.stopPropagation();
    if (e.button !== 0 || e.pointerType === "touch") return;
    const { day, min } = point(e);
    colsRef.current!.setPointerCapture(e.pointerId);
    setDrag({ kind, ev, day0: day, min0: min, dDays: 0, dMin: 0, moved: false });
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const { day, min } = point(e);
    if (d.kind === "create") {
      const cur = Math.floor(min / SNAP_MIN) * SNAP_MIN;
      if (cur !== d.cur) setDrag({ ...d, cur, moved: true });
      return;
    }
    const moved = d.moved || Math.abs(min - d.min0) * PX > 4 || day !== d.day0;
    if (!d.ev.editable) {
      if (moved !== d.moved) setDrag({ ...d, moved });
      return;
    }
    const dMin = snap(min - d.min0);
    const dDays = d.kind === "move" ? day - d.day0 : 0;
    if (dMin !== d.dMin || dDays !== d.dDays || moved !== d.moved) {
      setDrag({ ...d, dMin, dDays, moved });
    }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    if (d.kind === "create") {
      const a = Math.min(d.anchor, d.cur);
      const b = d.moved ? Math.max(d.anchor, d.cur) + SNAP_MIN : a + 60;
      const day = days[d.day];
      onCreate(minutesToDate(day, a), minutesToDate(day, Math.min(b, top, DAY_MIN)), false);
      return;
    }
    if (!d.moved) return onOpen(d.ev);
    if (!d.ev.editable || (d.dMin === 0 && d.dDays === 0)) return;
    const { start, end } = dragged(d);
    onMove(d.ev, start, end);
  };

  // live preview: the dragged event is drawn where it would land
  const shown =
    drag && drag.kind !== "create" && drag.moved && drag.ev.editable
      ? events.map((e) => {
          if (e.id !== drag.ev.id) return e;
          const { start, end } = dragged(drag);
          return { ...e, start: start.toISOString(), end: end.toISOString() };
        })
      : events;
  const activeId = drag && drag.kind !== "create" && drag.moved ? drag.ev.id : null;
  const cols = `3.5rem repeat(${days.length}, minmax(0, 1fr))`;
  const allDay = days.map((d) => events.filter((e) => e.all_day && onDay(e, d)));
  const hasAllDay = allDay.some((l) => l.length > 0);

  return (
    <div className="flex h-full min-h-[320px] flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-soft">
      {/* day headers + all-day row */}
      <div className="[scrollbar-gutter:stable] overflow-y-hidden border-b border-border/70">
        {/* one day: the page title already names it */}
        <div
          className={cn("grid", days.length === 1 && "hidden")}
          style={{ gridTemplateColumns: cols }}
        >
          <div />
          {days.map((d) => {
            const today = isSameDay(d, now);
            return (
              <button
                key={iso(d)}
                type="button"
                onClick={() => onDayClick?.(d)}
                className="flex flex-col items-center gap-0.5 py-2.5 transition-colors hover:bg-muted/50"
              >
                <span
                  className={cn(
                    "text-[11px] font-medium tracking-wide text-muted-foreground uppercase",
                    today && "text-primary",
                  )}
                >
                  {format(d, "EEE")}
                </span>
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full text-lg font-semibold tabular-nums",
                    today && "bg-primary text-primary-foreground",
                  )}
                >
                  {format(d, "d")}
                </span>
              </button>
            );
          })}
        </div>
        <div
          className={cn(
            "grid border-border/50",
            days.length > 1 && "border-t",
            !hasAllDay && "max-md:hidden md:min-h-7",
          )}
          style={{ gridTemplateColumns: cols }}
        >
          <div className="flex items-start justify-end pt-1.5 pr-2 text-[10px] text-muted-foreground uppercase">
            all-day
          </div>
          {days.map((d, i) => (
            <div
              key={iso(d)}
              className="flex min-w-0 cursor-pointer flex-col gap-0.5 border-l border-border/50 p-0.5 hover:bg-muted/30"
              onClick={(e) => e.target === e.currentTarget && onCreate(d, d, true)}
            >
              {allDay[i].map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onOpen(e)}
                  className="truncate rounded-md px-1.5 py-0.5 text-left text-xs font-medium transition hover:brightness-95"
                  style={{
                    background: `color-mix(in oklab, ${calColor(e.color)} 22%, var(--card))`,
                  }}
                >
                  {e.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* hours */}
      <div ref={scrollRef} className="relative flex-1 [scrollbar-gutter:stable] overflow-y-auto">
        <div className="grid" style={{ gridTemplateColumns: cols, height: (h1 - h0) * hourPx }}>
          <div className="relative">
            {Array.from({ length: h1 - h0 - 1 }, (_, i) => h0 + i + 1).map((h) => (
              <span
                key={h}
                className="absolute right-2 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums"
                style={{ top: (h - h0) * hourPx }}
              >
                {format(minutesToDate(days[0], h * 60), "h a")}
              </span>
            ))}
          </div>
          <div
            ref={colsRef}
            className="relative grid touch-pan-y"
            style={{
              gridColumn: "2 / -1",
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
            }}
            onPointerDown={startCreate}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDrag(null)}
          >
            {days.map((d, i) => {
              const today = isSameDay(d, now);
              const nowMin = now.getHours() * 60 + now.getMinutes();
              const isoDay = ((d.getDay() + 6) % 7) + 1;
              const workDay = work ? work.days.includes(isoDay) : !isWeekend(d);
              const shade = "color-mix(in oklab, var(--muted) 55%, transparent)";
              return (
                <div
                  key={iso(d)}
                  className={cn(
                    "relative border-l border-border/50",
                    !workDay && "bg-muted/40",
                    today && "bg-primary/[0.03]",
                  )}
                  style={{
                    backgroundImage: `linear-gradient(to bottom, var(--border) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--border) 45%, transparent) 1px, transparent 1px)`,
                    backgroundSize: `100% ${hourPx}px, 100% ${hourPx}px`,
                    backgroundPosition: `0 0, 0 ${hourPx / 2}px`,
                  }}
                  onClick={(e) => {
                    // touch: a tap on an empty slot creates a one-hour event
                    if (pointerType.current !== "touch" || e.target !== e.currentTarget) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    const slot = off + Math.floor((e.clientY - r.top) / PX / 30) * 30;
                    onCreate(
                      minutesToDate(d, slot),
                      minutesToDate(d, Math.min(slot + 60, DAY_MIN)),
                      false,
                    );
                  }}
                >
                  {work && workDay && (
                    <>
                      {work.start > off && (
                        <div
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0 top-0"
                          style={{ height: (work.start - off) * PX, background: shade }}
                        />
                      )}
                      {work.end < top && (
                        <div
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0"
                          style={{
                            top: (Math.max(work.end, off) - off) * PX,
                            bottom: 0,
                            background: shade,
                          }}
                        />
                      )}
                    </>
                  )}
                  {drag?.kind === "create" && drag.day === i && (
                    <div
                      className="pointer-events-none absolute inset-x-1 z-10 rounded-lg border border-dashed border-primary bg-primary/15 px-2 py-1 text-[11px] font-medium text-primary tabular-nums"
                      style={{
                        top: (Math.min(drag.anchor, drag.cur) - off) * PX,
                        height:
                          (drag.moved ? Math.abs(drag.cur - drag.anchor) + SNAP_MIN : 60) * PX,
                      }}
                    >
                      {fmtRange(
                        minutesToDate(d, Math.min(drag.anchor, drag.cur)),
                        minutesToDate(
                          d,
                          drag.moved
                            ? Math.max(drag.anchor, drag.cur) + SNAP_MIN
                            : Math.min(drag.anchor, drag.cur) + 60,
                        ),
                      )}
                    </div>
                  )}
                  {daySegments(shown, d)
                    .filter((seg) => seg.endMin > off && seg.startMin < top)
                    .map((seg) => ({
                      ...seg,
                      startMin: Math.max(seg.startMin, off),
                      endMin: Math.min(seg.endMin, top),
                    }))
                    .map((seg) => (
                      <EventBlock
                        key={seg.ev.id}
                        seg={seg}
                        px={PX}
                        off={off}
                        active={seg.ev.id === activeId}
                        past={parseISO(seg.ev.end) < now}
                        canResize={
                          seg.ev.editable &&
                          seg.endMin < top &&
                          iso(parseISO(seg.ev.end)) === iso(d)
                        }
                        onDown={(e, kind) => startEvent(e, seg.ev, kind)}
                        onTap={() => pointerType.current === "touch" && onOpen(seg.ev)}
                      />
                    ))}
                  {today && nowMin >= off && nowMin <= top && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-30 flex items-center"
                      style={{ top: (nowMin - off) * PX }}
                    >
                      <span className="-ml-1 size-2 rounded-full bg-[var(--series-red)]" />
                      <span className="h-[1.5px] flex-1 bg-[var(--series-red)]" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
