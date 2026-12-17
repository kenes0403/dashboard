import { Lock } from "lucide-react";

import type { Badge } from "@/api/client";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { BADGE_ICONS } from "./gamify";

/** Earned badges glow; locked ones show how far along you are. */
export function Badges({ badges }: { badges: Badge[] }) {
  const earned = badges.filter((b) => b.earned).length;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-base">Badges</CardTitle>
        <CardAction className="text-sm text-muted-foreground tabular-nums">
          {earned}/{badges.length}
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-3 gap-3">
          {badges.map((b, i) => {
            const Icon = BADGE_ICONS[b.icon] ?? Lock;
            return (
              <li
                key={b.id}
                className="animate-fade-up flex flex-col items-center gap-1 text-center"
                style={{ animationDelay: `${i * 30}ms` }}
                title={`${b.name}: ${b.description}${b.earned ? "" : ` (${b.progress}/${b.goal})`}`}
              >
                <span
                  className={cn(
                    "relative flex size-12 items-center justify-center rounded-full",
                    b.earned
                      ? "text-white shadow-md"
                      : "bg-[var(--viz-empty)] text-muted-foreground",
                  )}
                  style={
                    b.earned
                      ? {
                          background:
                            "linear-gradient(135deg, var(--series-yellow), var(--series-orange))",
                        }
                      : undefined
                  }
                >
                  <Icon className={cn("size-5", !b.earned && "opacity-50")} />
                  {!b.earned && (
                    <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90" aria-hidden>
                      <circle
                        cx="24"
                        cy="24"
                        r="22"
                        fill="none"
                        stroke="var(--series-orange)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 22}
                        strokeDashoffset={2 * Math.PI * 22 * (1 - b.progress / b.goal)}
                      />
                    </svg>
                  )}
                </span>
                <span
                  className={cn(
                    "text-xs leading-tight",
                    b.earned ? "font-medium" : "text-muted-foreground",
                  )}
                >
                  {b.name}
                </span>
                {!b.earned && (
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {b.progress}/{b.goal}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
