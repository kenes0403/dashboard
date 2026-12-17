import { format } from "date-fns";
import { AlarmClock, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { Reminder, ReminderIn } from "@/api/client";
import { useDeleteReminder, useReminders, useSaveReminder } from "@/api/push";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WEEKDAYS_SHORT } from "@/lib/dates";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const PRESETS: ReminderIn[] = [
  { title: "Time for bed", body: "Put the phone down", at: "22:30", days: EVERY_DAY },
  { title: "Wind down", body: "Screens off, lights low", at: "22:00", days: EVERY_DAY },
];

function clock(t: string) {
  const [h, m] = t.split(":").map(Number);
  return format(new Date(2000, 0, 1, h, m), "h:mm a");
}

function when(r: Reminder) {
  if (r.on_date) return `${format(new Date(`${r.on_date}T00:00`), "EEE, MMM d")} · once`;
  const s = [...(r.days ?? [])].sort().join(",");
  if (s === "1,2,3,4,5,6,7") return "Every day";
  if (s === "1,2,3,4,5") return "Weekdays";
  if (s === "6,7") return "Weekends";
  return (r.days ?? []).map((d) => WEEKDAYS_SHORT[d - 1]).join(", ");
}

function ReminderForm({ reminder, onDone }: { reminder: Reminder | null; onDone: () => void }) {
  const save = useSaveReminder();
  const del = useDeleteReminder();
  const [f, setF] = useState({
    title: reminder?.title ?? "",
    body: reminder?.body ?? "",
    at: (reminder?.at ?? "22:30").slice(0, 5),
    days: reminder?.days?.length ? reminder.days : EVERY_DAY,
    once: Boolean(reminder?.on_date),
    on_date: reminder?.on_date ?? "",
  });
  const bad = !f.title.trim() || !f.at || (f.once ? !f.on_date : !f.days.length);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: ReminderIn = {
      title: f.title.trim(),
      body: f.body.trim() || null,
      at: f.at,
      days: f.once ? [] : f.days,
      on_date: f.once ? f.on_date : null,
      enabled: true,
    };
    save.mutate({ id: reminder?.id, body }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} className="grid gap-2.5 rounded-lg border p-3">
      <Input
        autoFocus
        placeholder="Reminder, e.g. Time for bed"
        value={f.title}
        maxLength={100}
        onChange={(e) => setF({ ...f, title: e.target.value })}
        aria-label="Reminder title"
      />
      <Input
        placeholder="Note (optional)"
        value={f.body}
        maxLength={200}
        onChange={(e) => setF({ ...f, body: e.target.value })}
        aria-label="Reminder note"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="time"
          className="w-32"
          value={f.at}
          onChange={(e) => setF({ ...f, at: e.target.value })}
          aria-label="Time"
        />
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={f.once ? "once" : "weekly"}
          onValueChange={(v) => v && setF({ ...f, once: v === "once" })}
        >
          <ToggleGroupItem value="weekly" className="px-3">
            Repeat
          </ToggleGroupItem>
          <ToggleGroupItem value="once" className="px-3">
            Once
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {f.once ? (
        <Input
          type="date"
          className="w-44"
          value={f.on_date}
          onChange={(e) => setF({ ...f, on_date: e.target.value })}
          aria-label="Date"
        />
      ) : (
        <ToggleGroup
          type="multiple"
          variant="outline"
          size="sm"
          value={f.days.map(String)}
          onValueChange={(v) => setF({ ...f, days: v.map(Number).sort() })}
          className="flex-wrap justify-start"
        >
          {WEEKDAYS_SHORT.map((w, i) => (
            <ToggleGroupItem key={w} value={String(i + 1)} className="px-2.5" aria-label={w}>
              {w.slice(0, 2)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <div className="flex items-center gap-2">
        {reminder && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => del.mutate(reminder.id, { onSuccess: onDone })}
          >
            <Trash2 /> Delete
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={bad || save.isPending}>
          {reminder ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  );
}

/** The user's own push reminders ("Time for bed"), managed in the Notifications dialog. */
export function RemindersSection() {
  const list = useReminders();
  const save = useSaveReminder();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const rows = list.data ?? [];

  const toggle = (r: Reminder, enabled: boolean) =>
    save.mutate({
      id: r.id,
      body: {
        title: r.title,
        body: r.body,
        at: r.at.slice(0, 5),
        days: r.days,
        on_date: r.on_date,
        enabled,
      },
    });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 border-t pt-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <AlarmClock className="size-4" /> Reminders
      </div>
      {list.isPending && <Skeleton className="h-12" />}
      {rows.map((r) =>
        editing === r.id ? (
          <ReminderForm key={r.id} reminder={r} onDone={() => setEditing(null)} />
        ) : (
          <div key={r.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
            <span className="w-[4.5rem] shrink-0 font-semibold tabular-nums">{clock(r.at)}</span>
            <button
              type="button"
              className="min-w-0 flex-1 text-left"
              onClick={() => setEditing(r.id)}
            >
              <span className="block truncate font-medium">{r.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {when(r)}
                {r.body ? ` · ${r.body}` : ""}
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground"
              aria-label={`Edit ${r.title}`}
              onClick={() => setEditing(r.id)}
            >
              <Pencil />
            </Button>
            <Switch
              checked={r.enabled ?? true}
              onCheckedChange={(v) => toggle(r, v)}
              aria-label={`${r.title} on`}
            />
          </div>
        ),
      )}
      {editing === "new" ? (
        <ReminderForm reminder={null} onDone={() => setEditing(null)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
            <Plus /> Add reminder
          </Button>
          {PRESETS.filter((p) => !rows.some((r) => r.title === p.title)).map((p) => (
            <Button
              key={p.title}
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => save.mutate({ body: p })}
            >
              + {p.title} {clock(p.at)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
