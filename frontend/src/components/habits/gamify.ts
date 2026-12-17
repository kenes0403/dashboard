import {
  Check,
  Crown,
  Flame,
  Shield,
  Sparkles,
  Star,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";

import type { HabitProgress } from "@/api/client";

export const BADGE_ICONS: Record<string, LucideIcon> = {
  flame: Flame,
  shield: Shield,
  crown: Crown,
  star: Star,
  sparkles: Sparkles,
  check: Check,
  zap: Zap,
  trophy: Trophy,
};

/** The flame heats up with the streak: yellow, orange, red, then a violet "blue flame". */
export function flameColor(streak: number): string {
  if (streak >= 30) return "var(--series-violet)";
  if (streak >= 7) return "var(--series-red)";
  if (streak >= 3) return "var(--series-orange)";
  if (streak >= 1) return "var(--series-yellow)";
  return "var(--muted-foreground)";
}

/** XP a check would earn now; mirrors the server's habit_xp for the newest day. */
export function xpForCheck(streakSoFar: number, scheduled: boolean): number {
  return scheduled ? 10 + 2 * Math.min(streakSoFar, 10) : 5;
}

const SEEN_KEY = "lifeos.habits.seen";

/** Toast on a level-up or a newly earned badge (but not on the first visit). */
export function useAchievementToasts(p: HabitProgress | undefined) {
  useEffect(() => {
    if (!p) return;
    const earned = p.badges.filter((b) => b.earned).map((b) => b.id);
    const raw = localStorage.getItem(SEEN_KEY);
    localStorage.setItem(SEEN_KEY, JSON.stringify({ level: p.level, badges: earned }));
    if (!raw) return;
    let seen: { level: number; badges: string[] };
    try {
      seen = JSON.parse(raw);
    } catch {
      return;
    }
    if (p.level > seen.level) {
      toast.success(`Level up! You're level ${p.level}: ${p.title}`, { icon: "🏆" });
    }
    for (const b of p.badges) {
      if (b.earned && !seen.badges.includes(b.id)) {
        toast.success(`Badge unlocked: ${b.name}`, { description: b.description, icon: "🎖️" });
      }
    }
  }, [p]);
}
