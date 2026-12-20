import type { Habit } from "@/api/client";

export type HabitSource = NonNullable<Habit["source"]>;

/** Where a quota's daily count comes from; "hand" = logged with +/- buttons. */
export const SOURCES: { value: HabitSource | "hand"; label: string }[] = [
  { value: "hand", label: "I log it by hand" },
  { value: "apps:devops:custom", label: "Applications · DevOps/SRE with custom resume" },
  { value: "apps:devops", label: "Applications · DevOps/SRE" },
  { value: "apps:support", label: "Applications · Support/SysAdmin" },
  { value: "apps:custom", label: "Applications · any track, custom resume" },
  { value: "apps:all", label: "Applications · all" },
];

export const sourceLabel = (s: Habit["source"]) =>
  SOURCES.find((x) => x.value === (s ?? "hand"))?.label ?? "";

/** A "must do": several a day, or counted from Applications. */
export const isQuota = (h: Pick<Habit, "target" | "source">) => h.target > 1 || !!h.source;
