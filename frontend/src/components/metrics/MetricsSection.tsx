import { Link2, Pencil, Plus } from "lucide-react";
import { useState } from "react";

import type { Entry, Habit, Metric } from "@/api/client";
import { useEntries, useMetrics } from "@/api/dashboard";
import { ColorDot, EmptyState } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { nextColor } from "@/lib/colors";
import { daysAgoISO } from "@/lib/dates";
import { fmtValue } from "@/lib/format";

import { MetricChart } from "./MetricChart";
import { MetricDialog } from "./MetricDialog";
import { MetricQuickInput } from "./MetricQuickInput";

const RANGES = [7, 30, 90] as const;

function hits(m: Metric, v: number) {
  if (m.target === null) return v > 0;
  return m.target_direction === "at_most" ? v <= m.target : v >= m.target;
}

function summary(m: Metric, entries: Entry[], days: number) {
  const vals = entries.map((e) => e.value);
  if (m.kind === "bool") return `${vals.filter((v) => v > 0).length} of ${days} days`;
  if (!entries.length) return "no entries";
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const onTarget =
    m.target !== null ? ` · on target ${vals.filter((v) => hits(m, v)).length}×` : "";
  return `average ${fmtValue(m, avg)}${onTarget}`;
}

/** Daily numbers with trend charts; a metric linked to a habit ticks it off. */
export function MetricsSection({ today, habits }: { today: string; habits: Habit[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);
  const [editing, setEditing] = useState<Metric | "new" | null>(null);
  const start = daysAgoISO(range - 1);

  const metrics = useMetrics();
  const entries = useEntries(start, today);
  const habitName = new Map(habits.map((h) => [h.id, h.name]));

  const byMetric = new Map<number, Entry[]>();
  for (const e of entries.data ?? []) {
    byMetric.set(e.metric_id, [...(byMetric.get(e.metric_id) ?? []), e]);
  }

  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Metrics</h2>
          <p className="text-sm text-muted-foreground">
            Link a metric to a habit and hitting the target checks the habit off.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(range)}
            onValueChange={(v) => v && setRange(Number(v) as (typeof RANGES)[number])}
          >
            {RANGES.map((r) => (
              <ToggleGroupItem key={r} value={String(r)} className="px-3">
                {r}d
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus /> Metric
          </Button>
        </div>
      </div>

      {metrics.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : !metrics.data?.length ? (
        <EmptyState>
          No metrics yet. Add one, e.g. “Sleep, h” with a target of 8, linked to a “Sleep 8h” habit.
        </EmptyState>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {metrics.data.map((m) => {
            const list = byMetric.get(m.id) ?? [];
            const todayValue = list.find((e) => e.date === today)?.value ?? null;
            const linked = m.habit_id !== null ? habitName.get(m.habit_id) : undefined;
            return (
              <Card key={m.id} className="gap-4">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ColorDot token={m.color} />
                    <span>
                      {m.name}
                      {m.unit && (
                        <span className="font-normal text-muted-foreground">, {m.unit}</span>
                      )}
                    </span>
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {summary(m, list, range)}
                    {linked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                        <Link2 className="size-3" /> {linked}
                      </span>
                    )}
                  </div>
                  <CardAction className="flex items-center gap-1">
                    <MetricQuickInput metric={m} day={today} value={todayValue} />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${m.name}`}
                      onClick={() => setEditing(m)}
                    >
                      <Pencil />
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent>
                  <MetricChart metric={m} entries={list} start={start} end={today} />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <MetricDialog
          open
          onOpenChange={(o) => !o && setEditing(null)}
          metric={editing === "new" ? undefined : editing}
          defaultColor={nextColor(metrics.data?.length ?? 0)}
        />
      )}
    </section>
  );
}
