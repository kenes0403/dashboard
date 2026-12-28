import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import type { Habit } from "@/api/client";
import { useChecks, useHabitProgress, useHabits } from "@/api/dashboard";
import { EmptyState, PageHeader } from "@/components/common";
import { Medals } from "@/components/habits/Badges";
import { HabitDialog } from "@/components/habits/HabitDialog";
import { MatchHistory, RatingCard } from "@/components/habits/Rating";
import { TodayHabits } from "@/components/habits/TodayHabits";
import { WeekTable } from "@/components/habits/WeekTable";
import { YearHeatmap } from "@/components/habits/YearHeatmap";
import { useAchievementToasts } from "@/components/habits/gamify";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { nextColor } from "@/lib/colors";
import { daysAgoISO, todayISO } from "@/lib/dates";
import { habitStart } from "@/lib/habits";

/** Habits as a rating: every day is a match, Elo moves you through levels 1-10, medals. */
export function HabitsPage() {
  const today = todayISO();
  const yearStart = daysAgoISO(7 * 53);

  const habits = useHabits(today);
  const checks = useChecks(yearStart, today);
  const progress = useHabitProgress(today);
  useAchievementToasts(progress.data);

  const [editing, setEditing] = useState<Habit | "new" | null>(null);

  const byHabit = useMemo(() => {
    const m = new Map<number, Set<string>>();
    for (const c of checks.data ?? []) {
      if (!m.has(c.habit_id)) m.set(c.habit_id, new Set());
      m.get(c.habit_id)!.add(c.date);
    }
    return m;
  }, [checks.data]);

  const list = habits.data ?? [];
  // from the first habit's month, but check-ins are loaded for the last year only
  const floor = `${yearStart.slice(0, 7)}-01`;
  const firstMonth = list
    .map((h) => habitStart(h, byHabit.get(h.id)))
    .reduce((a, b) => (b < a ? b : a), `${today.slice(0, 7)}-01`);
  const calendarFrom = firstMonth < floor ? floor : firstMonth;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Habits"
        description="Every day is a match: do all habits due to win Elo and climb from level 1 to 10."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> Habit
          </Button>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          {progress.data ? <RatingCard p={progress.data} /> : <Skeleton className="h-64 w-full" />}

          {habits.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : !list.length ? (
            <EmptyState>
              No habits yet. Add one, e.g. “Workout” on weekdays, and play your first match.
            </EmptyState>
          ) : (
            <>
              <TodayHabits habits={list} today={today} winGain={progress.data?.win_gain ?? 25} />
              <WeekTable habits={list} byHabit={byHabit} today={today} onEdit={setEditing} />
            </>
          )}

          {list.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Every day</CardTitle>
                <p className="text-sm text-muted-foreground">
                  All habits together: the more of a day's habits you did, the brighter the day.
                </p>
              </CardHeader>
              <CardContent>
                <YearHeatmap habits={list} byHabit={byHabit} today={today} start={calendarFrom} />
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          {progress.data && <Medals medals={progress.data.medals} />}
          {progress.data && <MatchHistory p={progress.data} />}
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
