import { TrendingUp } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { LearningResource } from "@/api/client";
import { useSetProgress } from "@/api/education";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Steps offered as one-tap buttons, by unit. */
const STEPS: Record<string, number[]> = {
  "%": [5, 10, 25],
  pages: [10, 25, 50],
  lessons: [1, 3, 5],
  chapters: [1, 2],
  videos: [1, 3, 5],
  hours: [0.5, 1, 2],
};

/** Steps back: one big (e.g. −10 pages), one small (−1). */
const backSteps = (unit: string) => [...new Set([STEPS[unit]?.[0] ?? 1, 1])];

/** "Where am I now?": page number, percent, lessons… Saves on submit. */
export function ProgressUpdate({ r, compact }: { r: LearningResource; compact?: boolean }) {
  const setProgress = useSetProgress();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const cap = r.unit === "%" ? 100 : r.total;

  const save = (value: number) => {
    if (Number.isNaN(value)) return;
    const v = Math.max(0, cap ? Math.min(value, cap) : value);
    if (v === r.progress) return setOpen(false);
    setProgress.mutate(
      { id: r.id, value: v, before: r.status },
      { onSuccess: () => setOpen(false) },
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(Number(draft.replace(",", ".")));
  };

  const label =
    r.unit === "%" ? "Percent done" : r.unit === "pages" ? "I'm on page" : `${r.unit} done`;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(String(r.progress));
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className={compact ? "h-7 px-2 text-xs" : undefined}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Update progress of ${r.title}`}
        >
          <TrendingUp /> Update
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-64"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor={`p-${r.id}`} className="first-letter:uppercase">
              {label}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={`p-${r.id}`}
                autoFocus
                inputMode="decimal"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="tabular-nums"
              />
              {cap ? (
                <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                  {r.unit === "%" ? "%" : `/ ${cap}`}
                </span>
              ) : null}
            </div>
            {r.unit === "%" && (
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                aria-label="Percent done"
                value={Number(draft) || 0}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full accent-[var(--series-violet)]"
              />
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {(STEPS[r.unit] ?? [1]).map((s) => (
              <Button
                key={s}
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 px-2 text-xs"
                onClick={() => save(r.progress + s)}
              >
                +{s}
                {r.unit === "%" ? "%" : ""}
              </Button>
            ))}
            {cap ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 px-2 text-xs"
                onClick={() => save(cap)}
              >
                Finished
              </Button>
            ) : null}
          </div>
          {r.progress > 0 && (
            <div className="grid gap-1.5 border-t pt-2.5">
              <span className="text-xs text-muted-foreground">
                Went too far? Type a lower number above, or step back:
              </span>
              <div className="flex flex-wrap gap-1">
                {backSteps(r.unit).map((s) => (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => save(r.progress - s)}
                  >
                    −{s}
                    {r.unit === "%" ? "%" : ""}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs text-destructive"
                  onClick={() => save(0)}
                >
                  Reset to 0
                </Button>
              </div>
            </div>
          )}
          <Button type="submit" size="sm" disabled={setProgress.isPending}>
            Save
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
