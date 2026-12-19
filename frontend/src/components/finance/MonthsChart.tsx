import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { FinanceSummary } from "@/api/client";
import { fmtMonth, fmtMonthShort } from "@/lib/dates";
import { fmtMoney } from "@/lib/money";

const SERIES = [
  { key: "income", label: "Income", color: "var(--series-blue)" },
  { key: "expense", label: "Expenses", color: "var(--series-orange)" },
] as const;

/** Income and expenses per month, 12 months, with the same numbers as a table below. */
export function MonthsChart({ summary }: { summary: FinanceSummary }) {
  const money = (v: number) => fmtMoney(v, summary.currency);
  return (
    <div>
      <div className="mb-3 flex gap-4 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer>
          <BarChart
            data={summary.months}
            barGap={2}
            barCategoryGap="25%"
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis
              dataKey="month"
              tickFormatter={fmtMonthShort}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
            />
            <YAxis
              width={60}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => fmtMoney(v, summary.currency, true)}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
            />
            <Tooltip
              cursor={{ fill: "var(--viz-empty)" }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as FinanceSummary["months"][number] | undefined;
                if (!active || !p) return null;
                return (
                  <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                    <div className="text-muted-foreground">{fmtMonth(p.month)}</div>
                    {SERIES.map((s) => (
                      <div key={s.key} className="mt-1 flex items-center gap-1.5 tabular-nums">
                        <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                        {s.label}
                        <span className="ml-auto pl-3 font-medium">{money(p[s.key])}</span>
                      </div>
                    ))}
                  </div>
                );
              }}
            />
            {SERIES.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                fill={s.color}
                radius={[4, 4, 0, 0]}
                maxBarSize={20}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          Show as a table
        </summary>
        <table className="mt-2 w-full text-right tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Month</th>
              <th className="font-medium">Income</th>
              <th className="font-medium">Expenses</th>
              <th className="font-medium">Balance</th>
            </tr>
          </thead>
          <tbody>
            {[...summary.months].reverse().map((m) => (
              <tr key={m.month} className="border-t">
                <td className="py-1.5 text-left">{fmtMonth(m.month)}</td>
                <td>{money(m.income)}</td>
                <td>{money(m.expense)}</td>
                <td>{money(m.income - m.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
