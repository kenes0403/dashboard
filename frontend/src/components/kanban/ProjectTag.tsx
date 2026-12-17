import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** A project's colour dot and name, e.g. on Today's focus list. */
export function ProjectTag({
  name,
  color,
  className,
}: {
  name: string;
  color: string;
  className?: string;
}) {
  const c = seriesVar(color);
  return (
    <span
      className={cn(
        "inline-flex max-w-32 items-center gap-1.5 rounded-md px-1.5 py-px text-[11px] font-medium",
        className,
      )}
      style={{
        background: `color-mix(in oklab, ${c} 14%, transparent)`,
        color: `color-mix(in oklab, ${c} 75%, var(--foreground))`,
      }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: c }} />
      <span className="truncate">{name}</span>
    </span>
  );
}
