import { format } from "date-fns";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import type { Habit, Metric } from "@/api/client";
import { useChecks, useEntries, useHabitProgress, useHabits, useMetrics } from "@/api/dashboard";
import { ColorDot, EmptyState, PageHeader } from "@/components/common";
import { Badges } from "@/components/habits/Badges";
import { HabitDialog } from "@/components/habits/HabitDialog";
import { ProgressHero } from "@/components/habits/ProgressHero";
import { TodayHabits } from "@/components/habits/TodayHabits";
import { WeekTable } from "@/components/habits/WeekTable";
import { YearHeatmap } from "@/components/habits/YearHeatmap";
import { useAchievementToasts } from "@/components/habits/gamify";
import { MetricsSection } from "@/components/metrics/MetricsSection";
import { FocusNotes } from "@/components/productivity/FocusNotes";
import { PomodoroWidget } from "@/components/productivity/Pomodoro";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { nextColor } from "@/lib/colors";
import { daysAgoISO, fromISO, todayISO } from "@/lib/dates";
import { habitStart } from "@/lib/habits";

/** Habits, the metrics that drive them, XP and badges, with the focus timer on the side. */
export function HabitsPage() {
  const today = todayISO();
  const yearStart = daysAgoISO(7 * 53);

  const habits = useHabits(today);
  const checks = useChecks(yearStart, today);
  const progress = useHabitProgress(today);
  const metrics = useMetrics();
  const todayEntries = useEntries(today, today);
  useAchievementToasts(progress.data);

  const [editing, setEditing] = useState<Habit | "new" | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const byHabit = useMemo(() => {
    const m = new Map<number, Set<string>>();
    for (const c of checks.data ?? []) {
      if (!m.has(c.habit_id)) m.set(c.habit_id, new Set());
      m.get(c.habit_id)!.add(c.date);
    }
    return m;
  }, [checks.data]);

  const drivers = useMemo(() => {
    const m = new Map<number, Metric>();
    for (const x of metrics.data ?? []) if (x.habit_id !== null) m.set(x.habit_id, x);
    return m;
  }, [metrics.data]);
  const values = new Map((todayEntries.data ?? []).map((e) => [e.metric_id, e.value]));

  const list = habits.data ?? [];
  const focus = list.find((h) => h.id === selected) ?? list[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Habits & metrics"
        description="Keep streaks alive, earn XP and level up. Metrics can check habits off for you."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> Habit
          </Button>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          {progress.data ? (
            <ProgressHero p={progress.data} />
          ) : (
            <Skeleton className="h-44 w-full" />
          )}

          {habits.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : !list.length ? (
            <EmptyState>
              No habits yet. Add one, e.g. “Workout” on weekdays, and start earning XP.
            </EmptyState>
          ) : (
            <>
              <TodayHabits habits={list} today={today} drivers={drivers} values={values} />
              <WeekTable
                habits={list}
                byHabit={byHabit}
                today={today}
                focusId={focus?.id}
                onSelect={setSelected}
                onEdit={setEditing}
              />
            </>
          )}

          <MetricsSection today={today} habits={list} />

          {focus && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ColorDot token={focus.color} />
                  {focus.name}: since{" "}
                  {format(fromISO(habitStart(focus, byHabit.get(focus.id))), "MMMM yyyy")}
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  Total check-ins: {focus.total_checks}, best streak {focus.best_streak}. Click a
                  row in the week table to pick another habit.
                </p>
              </CardHeader>
              <CardContent>
                <YearHeatmap
                  habit={focus}
                  start={habitStart(focus, byHabit.get(focus.id))}
                  checks={byHabit.get(focus.id) ?? new Set()}
                  today={today}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <PomodoroWidget />
          {progress.data && <Badges badges={progress.data.badges} />}
          <FocusNotes />
        </aside>
      </div>

      {editing && (
        <HabitDialog
          open
          onOpenChange={(o) => !o && setEditing(null)}
          habit={editing === "new" ? undefined : editing}
          defaultColor={nextColor(list.length)}
        />
      )}
    </div>
  );
}
