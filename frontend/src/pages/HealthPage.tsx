import { Dumbbell, Plus, Scale } from "lucide-react";
import { useState } from "react";

import type { HealthRecord, HealthRecordKind, Workout } from "@/api/client";
import { useHealthRecords, useWeight, useWorkouts } from "@/api/health";
import { EmptyState, PageHeader, StatTile } from "@/components/common";
import { Pill } from "@/components/formbits";
import { FileStrip } from "@/components/health/Files";
import { RecordDialog, WeightDialog, WorkoutDialog } from "@/components/health/HealthDialogs";
import { RECORD_KINDS, recordKind } from "@/components/health/kinds";
import { WeightChart } from "@/components/health/WeightChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { daysAgoISO, fmtDate, fmtDay, todayISO } from "@/lib/dates";

type Editing =
  | { what: "weight"; day?: string }
  | { what: "workout"; item?: Workout }
  | { what: "record"; id?: number }
  | null;

const SHORT = 6;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n).toFixed(1)} kg`;
const isOngoing = (r: HealthRecord) =>
  recordKind(r.kind).ends && (!r.resolved_on || r.resolved_on > todayISO());

function MoreButton({
  open,
  total,
  onClick,
}: {
  open: boolean;
  total: number;
  onClick: () => void;
}) {
  if (total <= SHORT) return null;
  return (
    <Button variant="ghost" size="sm" className="mt-2 w-fit" onClick={onClick}>
      {open ? "Show less" : `Show all ${total}`}
    </Button>
  );
}

export function HealthPage() {
  const weight = useWeight();
  const workouts = useWorkouts();
  const records = useHealthRecords();
  const [editing, setEditing] = useState<Editing>(null);
  const [allWeight, setAllWeight] = useState(false);
  const [allWorkouts, setAllWorkouts] = useState(false);
  const [filter, setFilter] = useState<HealthRecordKind | null>(null);

  const header = (
    <PageHeader
      title="Sport & health"
      description="Weight with photos, workouts, complaints, illnesses and test results."
      actions={
        <>
          <Button variant="outline" onClick={() => setEditing({ what: "weight" })}>
            <Scale /> Weight
          </Button>
          <Button variant="outline" onClick={() => setEditing({ what: "workout" })}>
            <Dumbbell /> Workout
          </Button>
          <Button onClick={() => setEditing({ what: "record" })}>
            <Plus /> Health record
          </Button>
        </>
      }
    />
  );

  if (weight.isError || workouts.isError || records.isError)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState>Couldn't load your data. Reload the page to try again.</EmptyState>
      </div>
    );
  if (!weight.data || !workouts.data || !records.data)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );

  const w = weight.data; // newest first
  const today = todayISO();
  const monthAgo = daysAgoISO(30);
  // the last weigh-in at least 30 days old, or the first one ever
  const base = w.find((e) => e.day <= monthAgo) ?? w.at(-1);
  const recent = workouts.data.filter((x) => x.day > monthAgo && x.day <= today);
  const minutes = recent.reduce((s, x) => s + (x.minutes ?? 0), 0);
  const ongoing = records.data.filter(isOngoing);
  const shown = records.data
    .filter((r) => !filter || r.kind === filter)
    .sort((a, b) => Number(isOngoing(b)) - Number(isOngoing(a)));

  return (
    <div className="flex flex-col gap-6">
      {header}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Weight"
          value={w[0] ? `${w[0].weight_kg} kg` : "—"}
          hint={w[0] ? fmtDate(w[0].day) : "not logged yet"}
        />
        <StatTile
          label="Change"
          value={w.length > 1 && base ? signed(w[0].weight_kg - base.weight_kg) : "—"}
          hint={w.length > 1 && base ? `since ${fmtDate(base.day)}` : "needs two entries"}
        />
        <StatTile
          label="Workouts, 30 days"
          value={recent.length}
          hint={minutes ? `${minutes} min in total` : undefined}
        />
        <StatTile
          label="Ongoing issues"
          value={ongoing.length}
          hint={ongoing.map((r) => r.title).join(", ") || "complaints and illnesses"}
        />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Weight</CardTitle>
            <CardAction>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Log weight"
                onClick={() => setEditing({ what: "weight" })}
              >
                <Plus />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {w.length > 1 && <WeightChart entries={w} />}
            {!w.length && <EmptyState>Log your weight to start the chart.</EmptyState>}
            <ul className="divide-y">
              {(allWeight ? w : w.slice(0, SHORT)).map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2.5">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left text-sm hover:text-primary"
                    onClick={() => setEditing({ what: "weight", day: e.day })}
                  >
                    <span className="font-medium tabular-nums">{e.weight_kg} kg</span>
                    <span className="ml-2 text-xs text-muted-foreground">{fmtDate(e.day)}</span>
                    {e.note && (
                      <span className="block truncate text-xs text-muted-foreground">{e.note}</span>
                    )}
                  </button>
                  <FileStrip files={e.files} small />
                </li>
              ))}
            </ul>
            <MoreButton
              open={allWeight}
              total={w.length}
              onClick={() => setAllWeight(!allWeight)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Workouts</CardTitle>
            <CardAction>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Add workout"
                onClick={() => setEditing({ what: "workout" })}
              >
                <Plus />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {!workouts.data.length && <EmptyState>No workouts yet.</EmptyState>}
            <ul className="divide-y">
              {(allWorkouts ? workouts.data : workouts.data.slice(0, SHORT)).map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    className="w-full py-2.5 text-left text-sm hover:text-primary"
                    onClick={() => setEditing({ what: "workout", item: x })}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="font-medium">{x.activity}</span>
                      <span className="text-xs text-muted-foreground">{fmtDate(x.day)}</span>
                      <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                        {[x.minutes && `${x.minutes} min`, x.distance_km && `${x.distance_km} km`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {x.note && (
                      <span className="block truncate text-xs text-muted-foreground">{x.note}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <MoreButton
              open={allWorkouts}
              total={workouts.data.length}
              onClick={() => setAllWorkouts(!allWorkouts)}
            />
          </CardContent>
        </Card>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Health records</h2>
        {records.data.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <Pill active={!filter} onClick={() => setFilter(null)}>
              All
            </Pill>
            {RECORD_KINDS.map((k) => (
              <Pill
                key={k.value}
                active={filter === k.value}
                onClick={() => setFilter(filter === k.value ? null : k.value)}
              >
                <k.icon className="size-3.5" /> {k.label}
              </Pill>
            ))}
          </div>
        )}
        {!shown.length && (
          <EmptyState>
            {filter
              ? "Nothing of this type."
              : "Write down a complaint or an illness, or attach test results."}
          </EmptyState>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {shown.map((r) => {
            const k = recordKind(r.kind);
            return (
              <div key={r.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
                <button
                  type="button"
                  className="group text-left"
                  onClick={() => setEditing({ what: "record", id: r.id })}
                >
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <k.icon className="size-3.5" /> {k.label} · {fmtDate(r.day)}
                    {k.ends && (
                      <Badge variant={isOngoing(r) ? "default" : "outline"} className="ml-auto">
                        {isOngoing(r) ? "Ongoing" : `Resolved ${fmtDay(r.resolved_on!)}`}
                      </Badge>
                    )}
                  </span>
                  <span className="mt-1.5 block font-medium group-hover:text-primary">
                    {r.title}
                  </span>
                  {r.notes && (
                    <span className="mt-1 line-clamp-4 block text-sm whitespace-pre-wrap text-muted-foreground">
                      {r.notes}
                    </span>
                  )}
                </button>
                <FileStrip files={r.files} />
              </div>
            );
          })}
        </div>
      </section>

      {editing?.what === "weight" && (
        <WeightDialog entries={w} day={editing.day} onClose={() => setEditing(null)} />
      )}
      {editing?.what === "workout" && (
        <WorkoutDialog workout={editing.item} onClose={() => setEditing(null)} />
      )}
      {editing?.what === "record" && (
        <RecordDialog
          record={records.data.find((r) => r.id === editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
