import { addDays, endOfISOWeek, format, startOfISOWeek } from "date-fns";
import { Check, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import {
  calColor,
  deviceTz,
  useAvailability,
  useAvailabilityPrefs,
  useDeleteRoutine,
  useRoutines,
  useSaveAvailabilityPrefs,
  useSaveRoutine,
} from "@/api/calendar";
import type { AvailabilityPrefs, Routine, RoutineIn } from "@/api/client";
import { ColorPicker } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { iso, WEEKDAYS_SHORT } from "@/lib/dates";

export type AvailabilityTab = "share" | "hours" | "routines";

type Range = "7d" | "this" | "next" | "14d";
const RANGES: { id: Range; label: string }[] = [
  { id: "7d", label: "Next 7 days" },
  { id: "this", label: "This week" },
  { id: "next", label: "Next week" },
  { id: "14d", label: "Next 2 weeks" },
];

function rangeDates(r: Range): [string, string] {
  const today = new Date();
  if (r === "this") return [iso(today), iso(endOfISOWeek(today))];
  if (r === "next") {
    const mon = addDays(startOfISOWeek(today), 7);
    return [iso(mon), iso(addDays(mon, 6))];
  }
  return [iso(today), iso(addDays(today, r === "7d" ? 6 : 13))];
}

/** "08:00:00" → "08:00" for <input type="time"> */
const hhmm = (t: string) => t.slice(0, 5);

/** "07:30:00" → "7:30 AM" */
function clock(t: string) {
  const [h, m] = t.split(":").map(Number);
  return format(new Date(2000, 0, 1, h, m), m ? "h:mm a" : "h a");
}

const daysLabel = (days: number[]) => {
  const s = [...days].sort().join(",");
  if (s === "1,2,3,4,5") return "Weekdays";
  if (s === "6,7") return "Weekends";
  if (s === "1,2,3,4,5,6,7") return "Every day";
  return days
    .slice()
    .sort()
    .map((d) => WEEKDAYS_SHORT[d - 1])
    .join(", ");
};

function DayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      size="sm"
      value={value.map(String)}
      onValueChange={(v) => onChange(v.map(Number).sort())}
      className="flex-wrap"
    >
      {WEEKDAYS_SHORT.map((w, i) => (
        <ToggleGroupItem key={w} value={String(i + 1)} className="px-2.5" aria-label={w}>
          {w.slice(0, 2)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

// ------------------------------------------------------------------ share

function ShareTab({ open }: { open: boolean }) {
  const [range, setRange] = useState<Range>("7d");
  const [start, end] = useMemo(() => rangeDates(range), [range]);
  const free = useAvailability(start, end, open);
  // hand edits apply until the computed text changes (other range, calendar changes)
  const [edit, setEdit] = useState<{ src: string; text: string } | null>(null);
  const src = free.data?.text ?? "";
  const text = edit && edit.src === src ? edit.text : src;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="grid gap-3">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={range}
        onValueChange={(v) => v && setRange(v as Range)}
        className="flex-wrap justify-start"
      >
        {RANGES.map((r) => (
          <ToggleGroupItem key={r.id} value={r.id} className="px-3">
            {r.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {free.isPending ? (
        <Skeleton className="h-44" />
      ) : free.isError ? (
        <p className="text-sm text-destructive">{free.error.message}</p>
      ) : (
        <Textarea
          value={text}
          onChange={(e) => setEdit({ src, text: e.target.value })}
          rows={Math.min(14, Math.max(5, text.split("\n").length + 1))}
          className="font-mono text-[13px] leading-relaxed"
          aria-label="Availability text"
        />
      )}
      <div className="flex items-center gap-2">
        <p className="mr-auto text-xs text-muted-foreground">
          Working hours minus events and routines. All-day events don't block time. Edit the text
          before copying if you like.
        </p>
        <Button onClick={copy} disabled={!text}>
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ working hours

function HoursForm({ prefs }: { prefs: AvailabilityPrefs }) {
  const save = useSaveAvailabilityPrefs();
  const [f, setF] = useState({
    ...prefs,
    work_start: hhmm(prefs.work_start ?? "08:00"),
    work_end: hhmm(prefs.work_end ?? "17:00"),
  });
  const tz = deviceTz();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ ...f, timezone: tz });
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="ws">Earliest</Label>
          <Input
            id="ws"
            type="time"
            step={1800}
            value={f.work_start}
            onChange={(e) => setF({ ...f, work_start: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="we">Latest</Label>
          <Input
            id="we"
            type="time"
            step={1800}
            value={f.work_end}
            onChange={(e) => setF({ ...f, work_end: e.target.value })}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label>Days</Label>
        <DayPicker value={f.work_days ?? []} onChange={(v) => setF({ ...f, work_days: v })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label>Shortest slot</Label>
          <Select
            value={String(f.min_slot_min)}
            onValueChange={(v) => setF({ ...f, min_slot_min: Number(v) })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[30, 45, 60, 90].map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m} min
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>Buffer around events</Label>
          <Select
            value={String(f.buffer_min)}
            onValueChange={(v) => setF({ ...f, buffer_min: Number(v) })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[0, 15, 30].map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m ? `${m} min` : "None"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <p className="mr-auto text-xs text-muted-foreground">Time zone: {tz} (this device)</p>
        <Button type="submit" disabled={save.isPending || !f.work_days?.length}>
          Save
        </Button>
      </div>
    </form>
  );
}

function HoursTab() {
  const prefs = useAvailabilityPrefs();
  if (!prefs.data) return <Skeleton className="h-56" />;
  return <HoursForm prefs={prefs.data} />;
}

// ------------------------------------------------------------------ routines

const EMPTY: RoutineIn = {
  title: "",
  days: [1, 2, 3, 4, 5],
  start_time: "07:30",
  end_time: "08:30",
  color: "orange",
};

function RoutineForm({ routine, onDone }: { routine: Routine | null; onDone: () => void }) {
  const save = useSaveRoutine();
  const del = useDeleteRoutine();
  const [f, setF] = useState<RoutineIn>(
    routine
      ? { ...routine, start_time: hhmm(routine.start_time), end_time: hhmm(routine.end_time) }
      : EMPTY,
  );
  const bad = !f.title.trim() || !f.days.length || f.end_time <= f.start_time;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ id: routine?.id, body: { ...f, title: f.title.trim() } }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border p-3">
      <Input
        autoFocus
        placeholder="e.g. School drop-off"
        value={f.title}
        maxLength={200}
        onChange={(e) => setF({ ...f, title: e.target.value })}
        aria-label="Title"
      />
      <DayPicker value={f.days} onChange={(v) => setF({ ...f, days: v })} />
      <div className="grid grid-cols-2 gap-3">
        <Input
          type="time"
          step={900}
          value={f.start_time}
          onChange={(e) => setF({ ...f, start_time: e.target.value })}
          aria-label="From"
        />
        <Input
          type="time"
          step={900}
          value={f.end_time}
          onChange={(e) => setF({ ...f, end_time: e.target.value })}
          aria-label="To"
        />
      </div>
      <ColorPicker value={f.color ?? "orange"} onChange={(c) => setF({ ...f, color: c })} />
      <div className="flex items-center gap-2">
        {routine && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => del.mutate(routine.id, { onSuccess: onDone })}
          >
            <Trash2 /> Delete
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={bad || save.isPending}>
          {routine ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  );
}

function RoutinesTab({ editId }: { editId: number | null }) {
  const routines = useRoutines();
  const [editing, setEditing] = useState<number | "new" | null>(editId);
  const list = routines.data ?? [];
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Weekly blocks like school runs. They show on the calendar and count as busy in your
        availability. They stay in LifeOS (not synced to Google).
      </p>
      {routines.isPending && <Skeleton className="h-16" />}
      {list.map((r) =>
        editing === r.id ? (
          <RoutineForm key={r.id} routine={r} onDone={() => setEditing(null)} />
        ) : (
          <button
            key={r.id}
            type="button"
            onClick={() => setEditing(r.id)}
            className="flex items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition hover:bg-muted/50"
          >
            <span
              className="h-8 w-1 rounded-full"
              style={{ background: calColor(r.color ?? "orange") }}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.title}</span>
              <span className="text-xs text-muted-foreground">
                {daysLabel(r.days)} · {clock(r.start_time)} – {clock(r.end_time)}
              </span>
            </span>
            <Pencil className="size-4 text-muted-foreground" />
          </button>
        ),
      )}
      {editing === "new" ? (
        <RoutineForm routine={null} onDone={() => setEditing(null)} />
      ) : (
        <Button variant="outline" onClick={() => setEditing("new")} className="justify-self-start">
          <Plus /> Add routine
        </Button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ dialog

export function AvailabilityDialog({
  open,
  tab,
  routineId,
  onTab,
  onOpenChange,
}: {
  open: boolean;
  tab: AvailabilityTab;
  routineId: number | null;
  onTab: (t: AvailabilityTab) => void;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>My availability</DialogTitle>
          <DialogDescription>
            Free time in your working hours, as text to send a recruiter.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => onTab(v as AvailabilityTab)}>
          <TabsList className="w-full">
            <TabsTrigger value="share">Share</TabsTrigger>
            <TabsTrigger value="hours">Working hours</TabsTrigger>
            <TabsTrigger value="routines">Routines</TabsTrigger>
          </TabsList>
          <TabsContent value="share" className="pt-2">
            <ShareTab open={open} />
          </TabsContent>
          <TabsContent value="hours" className="pt-2">
            <HoursTab />
          </TabsContent>
          <TabsContent value="routines" className="pt-2">
            <RoutinesTab key={routineId ?? "list"} editId={routineId} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
