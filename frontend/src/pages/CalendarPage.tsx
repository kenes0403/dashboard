import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfISOWeek,
  endOfMonth,
  format,
  formatDistanceToNowStrict,
  isSameMonth,
  parseISO,
  startOfDay,
  startOfISOWeek,
  startOfMonth,
} from "date-fns";
import {
  AlertTriangle,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Keyboard,
  Layers,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  calColor,
  CALENDAR_CONNECT_URL,
  useAvailabilityPrefs,
  useCalendars,
  useEvents,
  useRoutines,
  useGoogleStatus,
  useSelectCalendars,
  useSyncNow,
  useSyncStatus,
  useUpdateEvent,
} from "@/api/calendar";
import type { GCalendar, GEvent, Routine } from "@/api/client";
import { firstName, useHousehold, usePartnerEvents, type PartnerCalendar } from "@/api/household";
import { AvailabilityDialog, type AvailabilityTab } from "@/components/calendar/AvailabilityDialog";
import { EventDialog, type Draft } from "@/components/calendar/EventDialog";
import { onDay } from "@/components/calendar/eventUtils";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { iso, todayISO, WEEKDAYS_SHORT } from "@/lib/dates";
import { cn } from "@/lib/utils";

type View = "day" | "week" | "month";
const VIEW_KEY = "lifeos.calendar.view";
const MAX_IN_CELL = 3;
const GRID_FROM = 5; // day/week grid shows 5 AM…
const GRID_TO = 21; // …to 9 PM

function loadView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "day" || v === "week" || v === "month") return v;
  } catch {
    /* storage unavailable */
  }
  return window.matchMedia("(max-width: 767px)").matches ? "day" : "week";
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const PARTNERS_KEY = "lifeos.calendar.partners";
const PARTNER_COLOR = "magenta";
const partnerCal = (uid: number) => `partner:${uid}`;
const isPartner = (e: GEvent) => e.calendar_id.startsWith("partner:");

/** The family's events, read-only, labelled with whose they are. */
function partnerEvents(data: PartnerCalendar[] | undefined): GEvent[] {
  return (data ?? []).flatMap((pc) =>
    pc.events.map((ev) => ({
      ...ev,
      id: 1_000_000_000 + pc.user_id * 10_000_000 + ev.id,
      calendar_id: partnerCal(pc.user_id),
      title: `${firstName(pc)}: ${ev.title}`,
      color: PARTNER_COLOR,
      editable: false,
      meet_url: null,
    })),
  );
}

/** Weekly routines as read-only events on the given days (id = -routine id). */
function routineEvents(routines: Routine[], days: Date[]): GEvent[] {
  const out: GEvent[] = [];
  for (const d of days) {
    const isoDay = ((d.getDay() + 6) % 7) + 1;
    for (const r of routines) {
      if (!r.days.includes(isoDay)) continue;
      const at = (t: string) => {
        const x = startOfDay(d);
        x.setMinutes(toMin(t));
        return x.toISOString();
      };
      out.push({
        id: -r.id,
        calendar_id: "routine",
        title: r.title,
        description: null,
        start: at(r.start_time),
        end: at(r.end_time),
        all_day: false,
        location: null,
        url: null,
        meet_url: null,
        color: r.color ?? "orange",
        editable: false,
        sync: "local",
      });
    }
  }
  return out;
}

function SyncPill() {
  const status = useSyncStatus();
  const syncNow = useSyncNow();
  const google = useGoogleStatus();
  const s = status.data;
  if (!s) return null;
  if (!s.connected) {
    if (google.data && !google.data.configured) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex items-center gap-1.5 px-2 text-sm text-muted-foreground">
              <CloudOff className="size-4" /> <span className="hidden sm:inline">LifeOS only</span>
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">
            To sync with Google, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and restart
            the api.
          </TooltipContent>
        </Tooltip>
      );
    }
    return (
      <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
        <a href={CALENDAR_CONNECT_URL}>
          <CloudOff /> Connect Google
        </a>
      </Button>
    );
  }
  const busy = syncNow.isPending || s.pending > 0;
  const label = s.error
    ? "Sync problem"
    : busy
      ? "Syncing…"
      : s.last_synced_at
        ? `Synced ${formatDistanceToNowStrict(parseISO(s.last_synced_at))} ago`
        : "Not synced yet";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => syncNow.mutate(0)}
          disabled={syncNow.isPending}
          className={cn("text-muted-foreground", s.error && "text-destructive")}
        >
          {s.error ? <AlertTriangle /> : busy ? <RefreshCw className="animate-spin" /> : <Cloud />}
          <span className="hidden sm:inline">{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        {s.error ?? "Two-way sync with Google Calendar. Click to sync now."}
      </TooltipContent>
    </Tooltip>
  );
}

function CalendarsPopover({
  partners,
  showPartners,
  onShowPartners,
}: {
  partners: { user_id: number; name: string }[];
  showPartners: boolean;
  onShowPartners: (v: boolean) => void;
}) {
  const cals = useCalendars();
  const select = useSelectCalendars();
  const google = (cals.data ?? []).filter((c) => c.google);
  const toggle = (id: string, on: boolean) => {
    const shown = google.filter((c) => c.shown).map((c) => c.id);
    select.mutate(on ? [...shown, id] : shown.filter((x) => x !== id));
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Calendars">
          <Layers />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <p className="mb-3 text-sm font-medium">Calendars</p>
        <div className="grid gap-2.5">
          {(cals.data ?? [])
            .filter((c) => !c.google)
            .map((c) => (
              <div key={c.id} className="flex items-center gap-2 text-sm">
                <span className="size-3.5 rounded" style={{ background: calColor(c.color) }} />
                {c.name}
                <span className="ml-auto text-xs text-muted-foreground">this app</span>
              </div>
            ))}
          {google.length > 0 && (
            <p className="mt-1 text-xs font-medium text-muted-foreground">Google</p>
          )}
          {google.map((c) => (
            <label key={c.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={c.shown}
                disabled={select.isPending}
                onCheckedChange={(v) => toggle(c.id, v === true)}
                style={
                  c.shown ? { background: c.color, borderColor: c.color } : { borderColor: c.color }
                }
              />
              <span className="truncate" title={c.name}>
                {c.name}
              </span>
            </label>
          ))}
          {partners.length > 0 && (
            <>
              <p className="mt-1 text-xs font-medium text-muted-foreground">Family</p>
              <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={showPartners}
                  onCheckedChange={(v) => onShowPartners(v === true)}
                  style={
                    showPartners
                      ? {
                          background: calColor(PARTNER_COLOR),
                          borderColor: calColor(PARTNER_COLOR),
                        }
                      : { borderColor: calColor(PARTNER_COLOR) }
                  }
                />
                <span className="truncate">{partners.map((p) => p.name).join(", ")}</span>
                <span className="ml-auto text-xs text-muted-foreground">view only</span>
              </label>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function MonthGrid({
  days,
  anchor,
  events,
  onOpen,
  onCreate,
  onDay: openDay,
}: {
  days: Date[];
  anchor: Date;
  events: GEvent[];
  onOpen: (e: GEvent) => void;
  onCreate: (d: Date) => void;
  onDay: (d: Date) => void;
}) {
  const today = todayISO();
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-soft">
      <div className="overflow-x-auto">
        <div className="grid min-w-[720px] grid-cols-[repeat(7,minmax(0,1fr))]">
          {WEEKDAYS_SHORT.map((w) => (
            <div
              key={w}
              className="border-b border-border/70 px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
            >
              {w}
            </div>
          ))}
          {days.map((d, i) => {
            const list = events.filter((e) => onDay(e, d));
            const key = iso(d);
            const isToday = key === today;
            return (
              <section
                key={key}
                onClick={(e) => e.target === e.currentTarget && onCreate(d)}
                className={cn(
                  "flex min-h-32 min-w-0 cursor-pointer flex-col gap-0.5 border-border/50 p-1.5 transition-colors hover:bg-muted/30 lg:min-h-36",
                  i % 7 !== 0 && "border-l",
                  i >= 7 && "border-t",
                  !isSameMonth(d, anchor) && "bg-muted/30 text-muted-foreground",
                )}
              >
                <button
                  type="button"
                  className={cn(
                    "mb-0.5 flex size-7 items-center justify-center rounded-full text-sm tabular-nums hover:bg-muted",
                    isToday &&
                      "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
                  )}
                  onClick={() => openDay(d)}
                >
                  {format(d, "d")}
                </button>
                {list.slice(0, MAX_IN_CELL).map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onOpen(e)}
                    className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-xs transition hover:bg-muted"
                    style={
                      e.all_day
                        ? {
                            background: `color-mix(in oklab, ${calColor(e.color)} 20%, var(--card))`,
                          }
                        : undefined
                    }
                  >
                    {!e.all_day && (
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ background: calColor(e.color) }}
                      />
                    )}
                    {!e.all_day && (
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {format(parseISO(e.start), "h:mma").toLowerCase()}
                      </span>
                    )}
                    <span className="truncate font-medium">{e.title}</span>
                  </button>
                ))}
                {list.length > MAX_IN_CELL && (
                  <button
                    type="button"
                    className="px-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => openDay(d)}
                  >
                    +{list.length - MAX_IN_CELL} more
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Height that fills the viewport below the element, above the page's bottom padding. */
function useFillHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const main = el.closest("main");
      const pb = main ? parseFloat(getComputedStyle(main).paddingBottom) : 16;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setH(Math.max(320, Math.floor(window.innerHeight - top - pb)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);
  return [ref, h] as const;
}

export function CalendarPage() {
  const [view, setViewState] = useState<View>(loadView);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [avail, setAvail] = useState<{ tab: AvailabilityTab; routineId: number | null } | null>(
    null,
  );
  const [availTab, setAvailTab] = useState<AvailabilityTab>("share");
  const prefs = useAvailabilityPrefs();
  const routines = useRoutines();
  const cals = useCalendars();
  const [fillRef, fillH] = useFillHeight();
  const update = useUpdateEvent();
  const syncNow = useSyncNow();

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage unavailable */
    }
  };

  // catch up with Google when the page opens (skipped if a pass ran in the last minute)
  const { mutate: sync } = syncNow;
  useEffect(() => sync(60), [sync]);

  const days = useMemo(() => {
    if (view === "day") return [anchor];
    if (view === "week")
      return Array.from({ length: 7 }, (_, i) => addDays(startOfISOWeek(anchor), i));
    const first = startOfISOWeek(startOfMonth(anchor));
    const n = differenceInCalendarDays(endOfISOWeek(endOfMonth(anchor)), first) + 1;
    return Array.from({ length: n }, (_, i) => addDays(first, i));
  }, [view, anchor]);
  const start = days[0].toISOString();
  const end = addDays(days[days.length - 1], 1).toISOString();
  const events = useEvents(start, end);
  const household = useHousehold();
  const hasPartners = (household.data?.people.length ?? 0) > 1;
  const [showPartners, setShowPartnersState] = useState(
    () => localStorage.getItem(PARTNERS_KEY) !== "off",
  );
  const setShowPartners = (v: boolean) => {
    setShowPartnersState(v);
    localStorage.setItem(PARTNERS_KEY, v ? "on" : "off");
  };
  const partnerQ = usePartnerEvents(start, end, hasPartners);
  const partnerList = useMemo(() => partnerQ.data ?? [], [partnerQ.data]);
  const partnerCals: GCalendar[] = partnerList.map((pc) => ({
    id: partnerCal(pc.user_id),
    name: `${firstName(pc)}'s calendar`,
    color: PARTNER_COLOR,
    primary: false,
    writable: false,
    shown: true,
    google: false,
  }));

  const step = (dir: 1 | -1) =>
    setAnchor((a) =>
      view === "month" ? addMonths(a, dir) : addDays(a, (view === "week" ? 7 : 1) * dir),
    );

  const newAt = (d: Date) => {
    const s = new Date(d);
    s.setMinutes(0, 0, 0);
    if (s.getHours() < 8) s.setHours(9);
    setDraft({ mode: "new", start: s, end: new Date(s.getTime() + 3600_000), allDay: false });
  };

  // keyboard: ← → to move, t today, d/w/m views, n new event
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || draft || avail) return;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const k = e.key.toLowerCase();
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (k === "t") setAnchor(startOfDay(new Date()));
      else if (k === "d") setView("day");
      else if (k === "w") setView("week");
      else if (k === "m") setView("month");
      else if (k === "n") newAt(new Date());
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const title =
    view === "month"
      ? format(anchor, "MMMM yyyy")
      : view === "week"
        ? isSameMonth(days[0], days[6])
          ? format(days[0], "MMMM yyyy")
          : `${format(days[0], "MMM")} – ${format(days[6], "MMM yyyy")}`
        : format(anchor, "EEEE, MMMM d");
  const list = useMemo(
    () => [...(events.data ?? []), ...(showPartners ? partnerEvents(partnerList) : [])],
    [events.data, partnerList, showPartners],
  );
  const p = prefs.data;
  const work = p
    ? {
        start: toMin(p.work_start ?? "08:00"),
        end: toMin(p.work_end ?? "17:00"),
        days: p.work_days ?? [1, 2, 3, 4, 5],
      }
    : undefined;
  const gridEvents = useMemo(
    () => [...list, ...routineEvents(routines.data ?? [], days)],
    [list, routines.data, days],
  );
  // visible hours: always 5 AM–9 PM; widened only if an event on screen falls outside
  const hours = useMemo((): [number, number] => {
    let lo = GRID_FROM;
    let hi = GRID_TO;
    for (const e of gridEvents) {
      if (e.all_day) continue;
      const s = parseISO(e.start);
      const en = parseISO(e.end);
      if (!days.some((d) => onDay(e, d))) continue;
      const sameDay = iso(s) === iso(en);
      lo = Math.min(lo, days.some((d) => iso(d) === iso(s)) ? s.getHours() : 0);
      hi = Math.max(hi, sameDay ? en.getHours() + (en.getMinutes() ? 1 : 0) : 24);
    }
    return [Math.max(0, lo), Math.min(24, hi)];
  }, [gridEvents, days]);
  const openAvail = (tab: AvailabilityTab, routineId: number | null = null) => {
    setAvailTab(tab);
    setAvail({ tab, routineId });
  };
  const openEvent = (e: GEvent) =>
    e.calendar_id === "routine"
      ? openAvail("routines", -e.id)
      : setDraft({ mode: "edit", event: e });
  const openDay = (d: Date) => {
    setAnchor(startOfDay(d));
    setView("day");
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex w-full items-center gap-1 sm:w-auto">
          <h1 className="mr-2 truncate text-[22px] leading-tight font-semibold tracking-tight sm:text-[26px]">
            {title}
          </h1>
          <div className="ml-auto flex items-center sm:ml-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className="hidden p-1 text-muted-foreground lg:inline-flex"
                  aria-label="Shortcuts"
                >
                  <Keyboard className="size-4" />
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                Drag on the grid to create, drag an event to move it, pull its bottom edge to
                resize. Keys: ← → · T today · D / W / M · N new.
              </TooltipContent>
            </Tooltip>
            <SyncPill />
          </div>
        </div>
        <div className="flex items-center rounded-lg border bg-card shadow-xs">
          <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="px-2.5"
            onClick={() => setAnchor(startOfDay(new Date()))}
          >
            Today
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => step(1)}>
            <ChevronRight />
          </Button>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          value={view}
          onValueChange={(v) => v && setView(v as View)}
          className="bg-card"
        >
          <ToggleGroupItem value="day" className="px-2.5 sm:px-3">
            Day
          </ToggleGroupItem>
          <ToggleGroupItem value="week" className="px-2.5 sm:px-3">
            Week
          </ToggleGroupItem>
          <ToggleGroupItem value="month" className="px-2.5 sm:px-3">
            Month
          </ToggleGroupItem>
        </ToggleGroup>
        <CalendarsPopover
          partners={partnerList.map((pc) => ({ user_id: pc.user_id, name: firstName(pc) }))}
          showPartners={showPartners}
          onShowPartners={setShowPartners}
        />
        <Button variant="outline" className="max-sm:px-2.5" onClick={() => openAvail("share")}>
          <CalendarCheck /> <span className="hidden sm:inline">Availability</span>
        </Button>
        <Button
          className="max-sm:px-2.5"
          onClick={() => newAt(view === "day" ? anchor : new Date())}
          disabled={!cals.data}
        >
          <Plus /> <span className="hidden sm:inline">New</span>
        </Button>
      </div>

      {events.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <span className="min-w-0 break-words">Couldn't load events: {events.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => void events.refetch()}>
            Retry
          </Button>
        </div>
      )}

      <div ref={fillRef}>
        {events.isPending && !events.isError ? (
          <Skeleton className="rounded-2xl" style={{ height: fillH ?? 480 }} />
        ) : view === "month" ? (
          <MonthGrid
            days={days}
            anchor={anchor}
            events={list}
            onOpen={openEvent}
            onCreate={(d) => newAt(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9))}
            onDay={openDay}
          />
        ) : (
          <div style={{ height: fillH ?? 480 }}>
            <TimeGrid
              key={view}
              days={days}
              events={gridEvents}
              hours={hours}
              work={work}
              onDayClick={view === "week" ? openDay : undefined}
              onOpen={openEvent}
              onCreate={(s, e, allDay) => setDraft({ mode: "new", start: s, end: e, allDay })}
              onMove={(ev, s, e) =>
                update.mutate({
                  id: ev.id,
                  patch: { start: s.toISOString(), end: e.toISOString() },
                  optimistic: { start: s.toISOString(), end: e.toISOString() },
                })
              }
            />
          </div>
        )}
      </div>

      {draft && cals.data && (
        <EventDialog
          key={draft.mode === "edit" ? draft.event.id : "new"}
          draft={draft}
          calendars={
            draft.mode === "edit" && isPartner(draft.event)
              ? [...cals.data, ...partnerCals]
              : cals.data
          }
          onClose={() => setDraft(null)}
        />
      )}
      <AvailabilityDialog
        open={avail !== null}
        tab={availTab}
        routineId={avail?.routineId ?? null}
        onTab={setAvailTab}
        onOpenChange={(v) => !v && setAvail(null)}
      />
    </div>
  );
}
