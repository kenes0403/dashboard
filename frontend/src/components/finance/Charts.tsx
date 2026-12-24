import { useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  type TooltipContentProps,
} from "recharts";

import type { Currency, FinanceSummary } from "@/api/client";
import { cn } from "@/lib/utils";

import { categoryOf, money, monthLabel, shortMonth } from "./money";

type MonthPoint = { month: string; total: number; current: boolean };

function MonthTip({ active, payload, currency }: TooltipContentProps & { currency: Currency }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as MonthPoint;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="text-muted-foreground">{monthLabel(p.month)}</div>
      <div className="mt-0.5 font-medium text-popover-foreground tabular-nums">
        {money(p.total, currency)}
      </div>
    </div>
  );
}

/** Six months of spending, one hue; the month on screen is the solid bar. */
export function MonthsChart({
  months,
  current,
  currency,
  onPick,
}: {
  months: FinanceSummary["months"];
  current: string;
  currency: Currency;
  onPick: (month: string) => void;
}) {
  const data: MonthPoint[] = months.map((m) => ({ ...m, current: m.month === current }));
  return (
    <div className="h-32 w-full">
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
          barCategoryGap="22%"
        >
          <XAxis
            dataKey="month"
            tickFormatter={shortMonth}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ fill: "var(--viz-empty)", radius: 6 }}
            content={(p) => <MonthTip {...p} currency={currency} />}
          />
          <Bar
            dataKey="total"
            radius={[4, 4, 0, 0]}
            minPointSize={2}
            isAnimationActive={false}
            onClick={(d: { payload?: MonthPoint }) => d.payload && onPick(d.payload.month)}
            className="cursor-pointer"
          >
            {data.map((d) => (
              <Cell key={d.month} fill="var(--series-violet)" fillOpacity={d.current ? 1 : 0.35} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Spending by category: one hue, biggest first; the icon names the category. */
export function CategoryBars({
  rows,
  currency,
  total,
}: {
  rows: FinanceSummary["by_category"];
  currency: Currency;
  total: number;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <ul className="grid gap-2.5" aria-label="Spending by category">
      {rows.map((r) => {
        const c = categoryOf(r.category);
        const share = total ? Math.round((r.total / total) * 100) : 0;
        return (
          <li
            key={r.category}
            className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-3"
            onMouseEnter={() => setHover(r.category)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <c.icon className="size-4" />
            </span>
            <div className="grid gap-1">
              <div className="flex items-baseline gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{c.label}</span>
                <span
                  className={cn(
                    "text-xs text-muted-foreground tabular-nums transition-opacity",
                    hover === r.category ? "opacity-100" : "opacity-0",
                  )}
                >
                  {r.count} × · {share}%
                </span>
                <span className="font-medium tabular-nums">{money(r.total, currency)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--viz-empty)]">
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{
                    width: `${(r.total / max) * 100}%`,
                    background: "var(--series-violet)",
                  }}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
