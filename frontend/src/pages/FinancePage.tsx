import {
  AlertCircle,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Plus,
  Repeat,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { Currency, Expense, Recurring } from "@/api/client";
import { useExpenses, usePayRecurring, useRecurring, useSummary } from "@/api/finance";
import { EmptyState, PageHeader } from "@/components/common";
import { CategoryBars, MonthsChart } from "@/components/finance/Charts";
import { Converter, CurrencyToggle } from "@/components/finance/Controls";
import { ExpenseDialog, RecurringDialog } from "@/components/finance/Dialogs";
import {
  categoryOf,
  convert,
  daysUntil,
  dueLabel,
  money,
  monthLabel,
  periodOf,
  shiftMonth,
  shortMonth,
  thisMonth,
} from "@/components/finance/money";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDay, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

const CURRENCY_KEY = "lifeos.finance.currency";

function useCurrency(): [Currency, (c: Currency) => void] {
  const [c, setC] = useState<Currency>(() =>
    localStorage.getItem(CURRENCY_KEY) === "KZT" ? "KZT" : "USD",
  );
  return [
    c,
    (next) => {
      localStorage.setItem(CURRENCY_KEY, next);
      setC(next);
    },
  ];
}

function Card({
  title,
  action,
  children,
  className,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("rounded-2xl border border-border/70 bg-card p-4 shadow-soft", className)}
    >
      <div className="mb-3 flex items-center gap-2">
        <h2 className="font-semibold">{title}</h2>
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Wallet;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-soft">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="truncate text-lg font-semibold tabular-nums">{value}</div>
        {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ rows

function ExpenseRow({
  e,
  currency,
  onOpen,
}: {
  e: Expense;
  currency: Currency;
  onOpen: () => void;
}) {
  const c = categoryOf(e.category);
  const other = e.currency !== currency;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <c.icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{e.title}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {e.subscription_id && <Repeat className="size-3" aria-label="recurring" />}
            <span className="truncate">{c.label}</span>
          </span>
        </span>
        <span className="text-right">
          <span className="block text-sm font-semibold tabular-nums">
            {money(e.amount, e.currency)}
          </span>
          {other && (
            <span className="block text-xs text-muted-foreground tabular-nums">
              ≈ {money(convert(e.amount, e.currency, currency, e.rate), currency)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function RecurringRow({
  r,
  currency,
  rate,
  onOpen,
}: {
  r: Recurring;
  currency: Currency;
  rate: number;
  onOpen: () => void;
}) {
  const pay = usePayRecurring();
  const c = categoryOf(r.category);
  const days = daysUntil(r.next_due);
  const late = r.active && days < 0;
  const soon = r.active && days <= 3;
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-muted/60",
        !r.active && "opacity-55",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <c.icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <span className="truncate">{r.name}</span>
            {r.url && <ExternalLink className="size-3 shrink-0 text-muted-foreground" />}
          </span>
          <span
            className={cn(
              "flex items-center gap-1 text-xs",
              late ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            {late && <AlertCircle className="size-3" />}
            {r.active ? dueLabel(r.next_due) : "paused"}
            <span className="text-muted-foreground">
              · {money(r.amount, r.currency)}
              {periodOf(r.period).per}
            </span>
          </span>
        </span>
        {r.currency !== currency && (
          <span className="hidden text-xs text-muted-foreground tabular-nums sm:block">
            ≈ {money(convert(r.amount, r.currency, currency, rate), currency)}
          </span>
        )}
      </button>
      {r.active && (
        <Button
          size="sm"
          variant={soon ? "default" : "outline"}
          className="h-7 shrink-0 px-2.5 text-xs"
          disabled={pay.isPending}
          title="Log this payment as an expense and move the due date"
          onClick={() => pay.mutate(r.id)}
        >
          Paid
        </Button>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ page

export function FinancePage() {
  const [currency, setCurrency] = useCurrency();
  const [month, setMonth] = useState(thisMonth);
  const summary = useSummary(month, currency);
  const expenses = useExpenses(month);
  const recurring = useRecurring();
  const [expenseDlg, setExpenseDlg] = useState<{ item?: Expense } | null>(null);
  const [recurringDlg, setRecurringDlg] = useState<{ item?: Recurring } | null>(null);

  const s = summary.data;
  const rate = s?.rate.usd_kzt ?? 0;
  const delta = s && s.prev_total > 0 ? (s.total - s.prev_total) / s.prev_total : null;
  const isNow = month === thisMonth();
  const upcomingTotal = (s?.upcoming ?? []).reduce(
    (sum, r) => sum + convert(r.amount, r.currency, currency, rate),
    0,
  );

  const days = new Map<string, Expense[]>();
  for (const e of expenses.data ?? []) days.set(e.spent_on, [...(days.get(e.spent_on) ?? []), e]);
  const dayTotal = (list: Expense[]) =>
    list.reduce((sum, e) => sum + convert(e.amount, e.currency, currency, e.rate), 0);
  const today = todayISO();

  const subs = recurring.data ?? [];
  const active = subs.filter((r) => r.active);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Finance"
        description="Expenses and recurring payments in dollars and tenge. Totals convert at the National Bank of Kazakhstan rate."
        actions={
          <>
            <CurrencyToggle value={currency} onChange={setCurrency} />
            <Button variant="outline" onClick={() => setRecurringDlg({})}>
              <Repeat /> Recurring
            </Button>
            <Button onClick={() => setExpenseDlg({})}>
              <Plus /> Expense
            </Button>
          </>
        }
      />

      {/* hero */}
      <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card p-5 shadow-soft md:p-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 -left-20 size-80 rounded-full opacity-60 blur-3xl"
          style={{
            background:
              "radial-gradient(closest-side, color-mix(in oklab, var(--primary) 26%, transparent), transparent)",
          }}
        />
        <div className="relative grid grid-cols-[minmax(0,1fr)] items-end gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Previous month"
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                <ChevronLeft />
              </Button>
              <span className="min-w-32 text-center text-sm font-medium text-primary">
                {monthLabel(month)}
              </span>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Next month"
                disabled={isNow}
                onClick={() => setMonth(shiftMonth(month, 1))}
              >
                <ChevronRight />
              </Button>
              {!isNow && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setMonth(thisMonth())}
                >
                  This month
                </Button>
              )}
            </div>
            <div className="mt-2 text-sm text-muted-foreground">Spent</div>
            {s ? (
              <div className="text-4xl font-semibold tracking-tight tabular-nums md:text-5xl">
                {money(s.total, currency)}
              </div>
            ) : (
              <Skeleton className="mt-1 h-12 w-48" />
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {delta !== null && (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-muted-foreground">
                  {delta > 0 ? (
                    <TrendingUp className="size-3.5" />
                  ) : (
                    <TrendingDown className="size-3.5" />
                  )}
                  {delta > 0 ? "+" : "−"}
                  {Math.abs(Math.round(delta * 100))}% vs {shortMonth(shiftMonth(month, -1))}
                </span>
              )}
              {s && s.count > 0 && (
                <span className="rounded-full bg-muted px-2 py-1 text-muted-foreground tabular-nums">
                  paid {money(s.native.USD ?? 0, "USD")} + {money(s.native.KZT ?? 0, "KZT")}
                </span>
              )}
              {s && (
                <span className="rounded-full bg-muted px-2 py-1 text-muted-foreground">
                  {s.count} expense{s.count === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>
          {s && (
            <MonthsChart months={s.months} current={month} currency={currency} onPick={setMonth} />
          )}
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile
          icon={Repeat}
          label="Recurring per month"
          value={s ? money(s.recurring_monthly, currency) : "—"}
          hint={s ? `${s.recurring_count} active` : undefined}
        />
        <Tile
          icon={CalendarClock}
          label="Due in the next 14 days"
          value={s ? money(upcomingTotal, currency) : "—"}
          hint={
            s
              ? s.upcoming.length
                ? s.upcoming.map((r) => r.name).join(", ")
                : "nothing due"
              : undefined
          }
        />
        <Tile
          icon={Wallet}
          label="Exchange rate"
          value={rate ? `1 $ = ${rate.toFixed(2)} ₸` : "—"}
          hint={
            s
              ? `${s.rate.source === "manual" ? "set by you" : "National Bank"} · ${fmtDay(s.rate.day)}`
              : undefined
          }
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card
          title="Expenses"
          action={
            <Button size="sm" variant="ghost" onClick={() => setExpenseDlg({})}>
              <Plus /> Add
            </Button>
          }
        >
          {expenses.isPending ? (
            <Skeleton className="h-64" />
          ) : days.size === 0 ? (
            <EmptyState>
              Nothing logged in {monthLabel(month)}.{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => setExpenseDlg({})}
              >
                Add an expense
              </button>
            </EmptyState>
          ) : (
            <div className="grid gap-4">
              {[...days.entries()].map(([day, list]) => (
                <div key={day}>
                  <div className="mb-1 flex items-baseline justify-between px-2 text-xs text-muted-foreground">
                    <span className="font-medium">{day === today ? "Today" : fmtDay(day)}</span>
                    <span className="tabular-nums">{money(dayTotal(list), currency)}</span>
                  </div>
                  <ul className="grid">
                    {list.map((e) => (
                      <ExpenseRow
                        key={e.id}
                        e={e}
                        currency={currency}
                        onOpen={() => setExpenseDlg({ item: e })}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <Card
            title="Recurring"
            action={
              <Button size="sm" variant="ghost" onClick={() => setRecurringDlg({})}>
                <Plus /> Add
              </Button>
            }
          >
            {recurring.isPending ? (
              <Skeleton className="h-32" />
            ) : !subs.length ? (
              <EmptyState>
                Subscriptions, rent, internet: add them once, then tap “Paid” each time.
              </EmptyState>
            ) : (
              <>
                <ul className="grid">
                  {[...active, ...subs.filter((r) => !r.active)].map((r) => (
                    <RecurringRow
                      key={r.id}
                      r={r}
                      currency={currency}
                      rate={rate}
                      onOpen={() => setRecurringDlg({ item: r })}
                    />
                  ))}
                </ul>
                {s && (
                  <div className="mt-2 flex justify-between border-t px-2 pt-2 text-xs text-muted-foreground">
                    <span>Per month</span>
                    <span className="font-medium text-foreground tabular-nums">
                      {money(s.recurring_monthly, currency)}
                    </span>
                  </div>
                )}
              </>
            )}
          </Card>

          <Card title="By category">
            {!s ? (
              <Skeleton className="h-32" />
            ) : !s.by_category.length ? (
              <p className="text-sm text-muted-foreground">No spending this month yet.</p>
            ) : (
              <CategoryBars rows={s.by_category} currency={currency} total={s.total} />
            )}
          </Card>

          <Converter />
        </div>
      </div>

      {expenseDlg && (
        <ExpenseDialog
          key={expenseDlg.item?.id ?? "new"}
          open
          onOpenChange={(o) => !o && setExpenseDlg(null)}
          expense={expenseDlg.item}
          defaultCurrency={currency}
        />
      )}
      {recurringDlg && (
        <RecurringDialog
          key={recurringDlg.item?.id ?? "new"}
          open
          onOpenChange={(o) => !o && setRecurringDlg(null)}
          item={recurringDlg.item}
          defaultCurrency={currency}
        />
      )}
    </div>
  );
}
