import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Minus,
  Plus,
  Repeat,
  Wallet,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { Currency, EntryKind, Expense, Recurring } from "@/api/client";
import { useExpenses, usePayRecurring, useRecurring, useSummary } from "@/api/finance";
import { firstName, useHousehold, usePeople } from "@/api/household";
import { EmptyState, PageHeader } from "@/components/common";
import { CategoryBars, INCOME_COLOR, MonthsChart, SPENT_COLOR } from "@/components/finance/Charts";
import { Converter } from "@/components/finance/Controls";
import { ExpenseDialog, RecurringDialog } from "@/components/finance/Dialogs";
import {
  CURRENCIES,
  categoryOf,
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

const WALLET_KEY = "lifeos.finance.wallet";

function useWallet(): [Currency, (c: Currency) => void] {
  const [c, setC] = useState<Currency>(() =>
    localStorage.getItem(WALLET_KEY) === "KZT" ? "KZT" : "USD",
  );
  return [
    c,
    (next) => {
      localStorage.setItem(WALLET_KEY, next);
      setC(next);
    },
  ];
}

function Card({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-soft">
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

/** Small pill tabs (All / Expenses / Income, Spent / Income). */
function Pills<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs transition-colors",
            value === o.id
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function change(now: number, before: number, prev: string): string | null {
  if (before <= 0) return null;
  const d = Math.round(((now - before) / before) * 100);
  return `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d)}% vs ${prev}`;
}

// ------------------------------------------------------------------ rows

function EntryRow({ e, by, onOpen }: { e: Expense; by?: string; onOpen: () => void }) {
  const c = categoryOf(e.category);
  const income = e.kind === "income";
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground"
          style={
            income
              ? { background: `color-mix(in oklab, ${INCOME_COLOR} 16%, transparent)` }
              : undefined
          }
        >
          <c.icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{e.title}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {e.subscription_id && <Repeat className="size-3" aria-label="recurring" />}
            <span className="truncate">
              {income ? "Income · " : ""}
              {c.label}
              {by && ` · ${by}`}
            </span>
          </span>
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {income ? "+" : "−"}
          {money(e.amount, e.currency)}
        </span>
      </button>
    </li>
  );
}

function RecurringRow({ r, onOpen }: { r: Recurring; onOpen: () => void }) {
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
          </span>
        </span>
        <span className="text-right text-sm font-medium tabular-nums">
          {money(r.amount, r.currency)}
          <span className="text-xs font-normal text-muted-foreground">
            {periodOf(r.period).per}
          </span>
        </span>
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

type EntryFilter = "all" | EntryKind;

export function FinancePage() {
  const household = useHousehold();
  const people = usePeople();
  const partners = (household.data?.people ?? []).filter((p) => !p.me);
  // who logged an entry, shown only once more than one person uses the wallet
  const addedBy = (id: number | null) => {
    const p = id === null ? undefined : people.get(id);
    return partners.length && p ? (p.me ? "you" : firstName(p)) : undefined;
  };
  const [wallet, setWallet] = useWallet();
  const [month, setMonth] = useState(thisMonth);
  const [filter, setFilter] = useState<EntryFilter>("all");
  const [catKind, setCatKind] = useState<EntryKind>("expense");
  const summary = useSummary(month, wallet);
  const entries = useExpenses(month);
  const recurring = useRecurring();
  const [entryDlg, setEntryDlg] = useState<{ item?: Expense; kind?: EntryKind } | null>(null);
  const [recurringDlg, setRecurringDlg] = useState<{ item?: Recurring } | null>(null);

  const s = summary.data?.currency === wallet ? summary.data : undefined;
  const isNow = month === thisMonth();
  const prev = shortMonth(shiftMonth(month, -1));
  const sign = wallet === "KZT" ? "₸" : "$";

  const mine = (entries.data ?? []).filter(
    (e) => e.currency === wallet && (filter === "all" || e.kind === filter),
  );
  const days = new Map<string, Expense[]>();
  for (const e of mine) days.set(e.spent_on, [...(days.get(e.spent_on) ?? []), e]);
  const net = (list: Expense[]) =>
    list.reduce((sum, e) => sum + (e.kind === "income" ? e.amount : -e.amount), 0);
  const today = todayISO();

  const subs = (recurring.data ?? []).filter((r) => r.currency === wallet);
  const upcomingTotal = (s?.upcoming ?? []).reduce((sum, r) => sum + r.amount, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Finance"
        description={
          partners.length
            ? `Shared with ${partners.map(firstName).join(", ")}. Two separate wallets, dollars and tenge, nothing is converted.`
            : "Two separate wallets, dollars and tenge: each shows only its own money, nothing is converted."
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setRecurringDlg({})}>
              <Repeat /> Recurring
            </Button>
            <Button variant="outline" onClick={() => setEntryDlg({ kind: "income" })}>
              <Plus /> Income
            </Button>
            <Button onClick={() => setEntryDlg({ kind: "expense" })}>
              <Minus /> Expense
            </Button>
          </>
        }
      />

      {/* wallet tabs */}
      <div role="tablist" aria-label="Wallet" className="grid grid-cols-2 gap-3 sm:max-w-md">
        {CURRENCIES.map((c) => {
          const on = wallet === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setWallet(c.id)}
              className={cn(
                "flex items-center gap-3 rounded-2xl border p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on
                  ? "border-primary bg-card shadow-soft ring-1 ring-primary"
                  : "border-border/70 bg-muted/40 text-muted-foreground hover:bg-card",
              )}
            >
              <span
                className={cn(
                  "flex size-10 items-center justify-center rounded-xl text-lg font-semibold",
                  on ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {c.sign}
              </span>
              <span>
                <span className="block font-semibold text-foreground">{c.label}</span>
                <span className="text-xs">{c.id} wallet</span>
              </span>
            </button>
          );
        })}
      </div>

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
            <div className="mt-2 text-sm text-muted-foreground">Balance this month · {sign}</div>
            {s ? (
              <div className="text-4xl font-semibold tracking-tight tabular-nums md:text-5xl">
                {s.balance > 0 ? "+" : ""}
                {money(s.balance, wallet)}
              </div>
            ) : (
              <Skeleton className="mt-1 h-12 w-48" />
            )}
            <div className="mt-4 grid max-w-md grid-cols-2 gap-3">
              {(
                [
                  ["Income", s?.income, s?.prev_income, INCOME_COLOR, ArrowDownLeft],
                  ["Spent", s?.spent, s?.prev_spent, SPENT_COLOR, ArrowUpRight],
                ] as const
              ).map(([label, v, before, color, Icon]) => (
                <div key={label} className="rounded-xl bg-muted/60 p-3">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className="flex size-5 items-center justify-center rounded-full text-white"
                      style={{ background: color }}
                    >
                      <Icon className="size-3" />
                    </span>
                    {label}
                  </div>
                  <div className="mt-1 truncate text-lg font-semibold tabular-nums">
                    {v === undefined ? "—" : money(v, wallet)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {(v !== undefined && before !== undefined && change(v, before, prev)) || " "}
                  </div>
                </div>
              ))}
            </div>
          </div>
          {s && (
            <MonthsChart months={s.months} current={month} currency={wallet} onPick={setMonth} />
          )}
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile
          icon={Repeat}
          label={`Recurring per month · ${sign}`}
          value={s ? money(s.recurring_monthly, wallet) : "—"}
          hint={s ? `${s.recurring_count} active` : undefined}
        />
        <Tile
          icon={CalendarClock}
          label="Due in the next 14 days"
          value={s ? money(upcomingTotal, wallet) : "—"}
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
          value={s ? `1 $ = ${s.rate.usd_kzt.toFixed(2)} ₸` : "—"}
          hint={
            s
              ? `${s.rate.source === "manual" ? "set by you" : s.rate.source === "default" ? "not loaded yet" : "National Bank"} · converter only`
              : undefined
          }
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card
          title={`Transactions · ${sign}`}
          action={
            <Pills
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { id: "all", label: "All" },
                { id: "expense", label: "Expenses" },
                { id: "income", label: "Income" },
              ]}
            />
          }
        >
          {entries.isPending ? (
            <Skeleton className="h-64" />
          ) : days.size === 0 ? (
            <EmptyState>
              Nothing in the {sign} wallet for {monthLabel(month)}.{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => setEntryDlg({ kind: filter === "income" ? "income" : "expense" })}
              >
                Add one
              </button>
            </EmptyState>
          ) : (
            <div className="grid gap-4">
              {[...days.entries()].map(([day, list]) => (
                <div key={day}>
                  <div className="mb-1 flex items-baseline justify-between px-2 text-xs text-muted-foreground">
                    <span className="font-medium">{day === today ? "Today" : fmtDay(day)}</span>
                    <span className="tabular-nums">
                      {net(list) > 0 ? "+" : ""}
                      {money(net(list), wallet)}
                    </span>
                  </div>
                  <ul className="grid">
                    {list.map((e) => (
                      <EntryRow
                        key={e.id}
                        e={e}
                        by={addedBy(e.added_by_id)}
                        onOpen={() => setEntryDlg({ item: e })}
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
            title={`Recurring · ${sign}`}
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
                No recurring payments in {sign}. Subscriptions, rent, internet: add them once, then
                tap “Paid” each time.
              </EmptyState>
            ) : (
              <>
                <ul className="grid">
                  {[...subs.filter((r) => r.active), ...subs.filter((r) => !r.active)].map((r) => (
                    <RecurringRow key={r.id} r={r} onOpen={() => setRecurringDlg({ item: r })} />
                  ))}
                </ul>
                {s && (
                  <div className="mt-2 flex justify-between border-t px-2 pt-2 text-xs text-muted-foreground">
                    <span>Per month</span>
                    <span className="font-medium text-foreground tabular-nums">
                      {money(s.recurring_monthly, wallet)}
                    </span>
                  </div>
                )}
              </>
            )}
          </Card>

          <Card
            title="By category"
            action={
              <Pills
                label="Category totals"
                value={catKind}
                onChange={setCatKind}
                options={[
                  { id: "expense", label: "Spent" },
                  { id: "income", label: "Income" },
                ]}
              />
            }
          >
            {!s ? (
              <Skeleton className="h-32" />
            ) : (catKind === "expense" ? s.by_category : s.income_by_category).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No {catKind === "expense" ? "spending" : "income"} in {sign} this month.
              </p>
            ) : (
              <CategoryBars
                rows={catKind === "expense" ? s.by_category : s.income_by_category}
                currency={wallet}
                total={catKind === "expense" ? s.spent : s.income}
                color={catKind === "expense" ? SPENT_COLOR : INCOME_COLOR}
              />
            )}
          </Card>

          <Converter />
        </div>
      </div>

      {entryDlg && (
        <ExpenseDialog
          key={entryDlg.item?.id ?? `new-${entryDlg.kind}`}
          open
          onOpenChange={(o) => !o && setEntryDlg(null)}
          expense={entryDlg.item}
          defaultCurrency={wallet}
          defaultKind={entryDlg.kind}
        />
      )}
      {recurringDlg && (
        <RecurringDialog
          key={recurringDlg.item?.id ?? "new"}
          open
          onOpenChange={(o) => !o && setRecurringDlg(null)}
          item={recurringDlg.item}
          defaultCurrency={wallet}
        />
      )}
    </div>
  );
}
