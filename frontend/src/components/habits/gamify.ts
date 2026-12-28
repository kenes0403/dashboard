import { Flame, Shield, Swords, Target, Trophy, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";

import type { HabitProgress } from "@/api/client";

export const MEDAL_ICONS: Record<string, LucideIcon> = {
  flame: Flame,
  swords: Swords,
  shield: Shield,
  target: Target,
  trophy: Trophy,
};

/** Level colours: grey 1, green 2-3, yellow 4-5, amber 6-7, orange 8-9, red 10. */
export function levelColor(level: number): string {
  if (level >= 10) return "var(--series-red)";
  if (level >= 8) return "var(--series-orange)";
  if (level >= 6) return "color-mix(in oklab, var(--series-yellow) 70%, var(--series-orange))";
  if (level >= 4) return "var(--series-yellow)";
  if (level >= 2) return "var(--series-green)";
  return "color-mix(in oklab, var(--muted-foreground) 70%, var(--background))";
}

export const TIERS = [
  { name: "Locked", from: "var(--viz-empty)", to: "var(--viz-empty)" },
  { name: "Bronze", from: "#e0a77a", to: "#9c5b2e" },
  { name: "Silver", from: "#f1f3f6", to: "#8a93a3" },
  { name: "Gold", from: "#ffe27a", to: "#c98a0b" },
  { name: "Diamond", from: "#b8f3ff", to: "#5b7cff" },
] as const;

/** The flame heats up with the streak: yellow, orange, red, then a violet "blue flame". */
export function flameColor(streak: number): string {
  if (streak >= 30) return "var(--series-violet)";
  if (streak >= 7) return "var(--series-red)";
  if (streak >= 3) return "var(--series-orange)";
  if (streak >= 1) return "var(--series-yellow)";
  return "var(--muted-foreground)";
}

const SEEN_KEY = "lifeos.habits.rating";

/** Toast on a level change or a new medal tier (but not on the first visit). */
export function useAchievementToasts(p: HabitProgress | undefined) {
  useEffect(() => {
    if (!p) return;
    const tiers = Object.fromEntries(p.medals.map((m) => [m.id, m.tier]));
    const raw = localStorage.getItem(SEEN_KEY);
    localStorage.setItem(SEEN_KEY, JSON.stringify({ level: p.level, tiers }));
    if (!raw) return;
    let seen: { level: number; tiers: Record<string, number> };
    try {
      seen = JSON.parse(raw);
    } catch {
      return;
    }
    if (p.level > seen.level) {
      toast.success(`Level up! You're level ${p.level}`, {
        description: `${p.elo} Elo`,
        icon: "🏆",
      });
    } else if (p.level < seen.level) {
      toast(`Down to level ${p.level}`, { description: "Win a few days to climb back." });
    }
    for (const m of p.medals) {
      if (m.tier > (seen.tiers?.[m.id] ?? 0)) {
        toast.success(`${TIERS[m.tier].name} medal: ${m.name}`, {
          description: m.description,
          icon: "🎖️",
        });
      }
    }
  }, [p]);
}
