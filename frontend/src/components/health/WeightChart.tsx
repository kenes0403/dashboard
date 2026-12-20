import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { WeightEntry } from "@/api/client";
import { fmtDate, fmtDay, fromISO, iso } from "@/lib/dates";

/** Weight over time, on a real time axis: gaps between weigh-ins keep their length. */
export function WeightChart({ entries }: { entries: WeightEntry[] }) {
  const data = [...entries]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((e) => ({ t: fromISO(e.day).getTime(), day: e.day, kg: e.weight_kg }));
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => fmtDay(iso(new Date(t)))}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={52}
            domain={[(min: number) => Math.floor(min) - 1, (max: number) => Math.ceil(max) + 1]}
            tickFormatter={(v: number) => v.toFixed(0)}
            allowDecimals={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
              if (!active || !p) return null;
              return (
                <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                  <div className="text-muted-foreground">{fmtDate(p.day)}</div>
                  <div className="mt-0.5 font-medium tabular-nums">{p.kg} kg</div>
                </div>
              );
            }}
          />
          <Area
            type="linear"
            dataKey="kg"
            stroke="var(--series-blue)"
            strokeWidth={2}
            fill="var(--series-blue)"
            fillOpacity={0.1}
            dot={
              data.length <= 31
                ? { r: 4, strokeWidth: 0, fill: "var(--series-blue)", fillOpacity: 1 }
                : false
            }
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)", fillOpacity: 1 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
