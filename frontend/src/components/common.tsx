import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { PALETTE, seriesVar } from "@/lib/colors";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (token: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
      {PALETTE.map((p) => (
        <button
          key={p.token}
          type="button"
          role="radio"
          aria-checked={value === p.token}
          aria-label={p.label}
          title={p.label}
          onClick={() => onChange(p.token)}
          className={cn(
            "size-7 rounded-full ring-offset-2 ring-offset-background transition",
            value === p.token ? "ring-2 ring-foreground" : "hover:scale-110",
          )}
          style={{ background: seriesVar(p.token) }}
        />
      ))}
    </div>
  );
}

export function ColorDot({ token, className }: { token: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full", className)}
      style={{ background: seriesVar(token) }}
    />
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** Small headline-number tile (a stat, not a chart). */
export function StatTile({
  label,
  value,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-soft">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
