import { useState, type FormEvent, type ReactNode } from "react";

import type {
  Currency,
  EntryKind,
  Expense,
  Recurring,
  RecurringPeriod,
  SpendCategory,
} from "@/api/client";
import {
  useDeleteExpense,
  useDeleteRecurring,
  useRate,
  useSaveExpense,
  useSaveRecurring,
} from "@/api/finance";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { CurrencyToggle } from "./Controls";
import { CATEGORIES, PERIODS, categoriesFor, convert, money } from "./money";

const parse = (s: string) => Number(s.replace(/[\s,]/g, "")) || 0;

/** Big amount field with the currency switch and the converted value under it. */
function AmountField({
  amount,
  currency,
  onAmount,
  onCurrency,
}: {
  amount: string;
  currency: Currency;
  onAmount: (v: string) => void;
  onCurrency: (c: Currency) => void;
}) {
  const rate = useRate().data?.usd_kzt ?? 0;
  const n = parse(amount);
  const other: Currency = currency === "USD" ? "KZT" : "USD";
  return (
    <div className="grid min-w-0 gap-2 rounded-2xl border bg-muted/40 p-4">
      <div className="flex items-center gap-3">
        <span className="text-3xl font-semibold text-muted-foreground">
          {currency === "USD" ? "$" : "₸"}
        </span>
        <input
          autoFocus
          required
          aria-label="Amount"
          inputMode="decimal"
          placeholder="0"
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
          className="w-full min-w-0 flex-1 bg-transparent text-4xl font-semibold tracking-tight tabular-nums outline-none placeholder:text-muted-foreground/40"
        />
        <CurrencyToggle value={currency} onChange={onCurrency} size="sm" />
      </div>
      <div className="text-sm text-muted-foreground tabular-nums">
        {n > 0 && rate ? `≈ ${money(convert(n, currency, other, rate), other)}` : " "}
      </div>
    </div>
  );
}

function CategoryPicker({
  value,
  onChange,
  options = CATEGORIES,
}: {
  value: SpendCategory;
  onChange: (c: SpendCategory) => void;
  options?: typeof CATEGORIES;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Category"
      className="grid grid-cols-4 gap-1.5 sm:grid-cols-7"
    >
      {options.map((c) => {
        const on = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={c.label}
            title={c.label}
            onClick={() => onChange(c.id)}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[10px] leading-tight transition outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on
                ? "border-primary bg-primary/10 text-foreground"
                : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted",
            )}
          >
            <c.icon className={cn("size-4", on && "text-primary")} />
            <span className="line-clamp-1 w-full text-center">{c.label.split(" ")[0]}</span>
          </button>
        );
      })}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" className="text-destructive" onClick={onClick}>
      Delete
    </Button>
  );
}

export function ExpenseDialog({
  open,
  onOpenChange,
  expense,
  defaultCurrency,
  defaultKind = "expense",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  expense?: Expense;
  defaultCurrency: Currency;
  defaultKind?: EntryKind;
}) {
  const save = useSaveExpense();
  const del = useDeleteExpense();
  const [kind, setKind] = useState<EntryKind>(expense?.kind ?? defaultKind);
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [currency, setCurrency] = useState<Currency>(expense?.currency ?? defaultCurrency);
  const [title, setTitle] = useState(expense?.title ?? "");
  const [category, setCategory] = useState<SpendCategory>(
    expense?.category ?? (defaultKind === "income" ? "salary" : "groceries"),
  );
  const [day, setDay] = useState(expense?.spent_on ?? todayISO());
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const options = categoriesFor(kind);
  const label = options.find((c) => c.id === category)?.label ?? "Expense";
  const switchKind = (k: EntryKind) => {
    setKind(k);
    if (!categoriesFor(k).some((c) => c.id === category))
      setCategory(k === "income" ? "salary" : "groceries");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parse(amount) <= 0) return;
    save.mutate(
      {
        id: expense?.id,
        data: {
          kind,
          title: title.trim() || label,
          amount: String(parse(amount)),
          currency,
          category,
          spent_on: day,
          notes: notes.trim() || null,
        },
      },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <DialogHeader>
            <DialogTitle>
              {expense ? "Edit" : "New"} {kind === "income" ? "income" : "expense"}
            </DialogTitle>
            <DialogDescription>
              Goes to the {currency === "KZT" ? "tenge (₸)" : "dollar ($)"} wallet only.
            </DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1.5">
            {(["expense", "income"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => switchKind(k)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                  kind === k
                    ? "border-primary bg-primary/10"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted",
                )}
              >
                {k === "expense" ? "− Expense" : "+ Income"}
              </button>
            ))}
          </div>
          <AmountField
            amount={amount}
            currency={currency}
            onAmount={setAmount}
            onCurrency={setCurrency}
          />
          <CategoryPicker value={category} onChange={setCategory} options={options} />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <Field label={kind === "income" ? "From" : "What for"} htmlFor="x-title">
              <Input
                id="x-title"
                maxLength={200}
                value={title}
                placeholder={label}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field label="Date" htmlFor="x-date">
              <Input
                id="x-date"
                type="date"
                required
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Notes" htmlFor="x-notes">
            <Textarea
              id="x-notes"
              rows={2}
              maxLength={5000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
          <DialogFooter className="gap-2 sm:justify-between">
            {expense ? (
              <DeleteButton
                onClick={() =>
                  confirm(`Delete “${expense.title}”?`) &&
                  del.mutate(expense.id, { onSuccess: () => onOpenChange(false) })
                }
              />
            ) : (
              <span />
            )}
            <Button type="submit" disabled={save.isPending || parse(amount) <= 0}>
              {expense ? "Save" : kind === "income" ? "Add income" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** First of next month: the usual due date for rent and most subscriptions. */
function nextMonthFirst(): string {
  const d = new Date();
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-01`;
}

export function RecurringDialog({
  open,
  onOpenChange,
  item,
  defaultCurrency,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  item?: Recurring;
  defaultCurrency: Currency;
}) {
  const save = useSaveRecurring();
  const del = useDeleteRecurring();
  const [amount, setAmount] = useState(item ? String(item.amount) : "");
  const [currency, setCurrency] = useState<Currency>(item?.currency ?? defaultCurrency);
  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState<SpendCategory>(item?.category ?? "subscriptions");
  const [period, setPeriod] = useState<RecurringPeriod>(item?.period ?? "monthly");
  const [due, setDue] = useState(item?.next_due ?? nextMonthFirst());
  const [url, setUrl] = useState(item?.url ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parse(amount) <= 0 || !name.trim()) return;
    save.mutate(
      {
        id: item?.id,
        data: {
          name: name.trim(),
          amount: String(parse(amount)),
          currency,
          category,
          period,
          next_due: due,
          url: url.trim() || null,
        },
      },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <DialogHeader>
            <DialogTitle>{item ? "Edit recurring payment" : "New recurring payment"}</DialogTitle>
            <DialogDescription>
              Subscriptions, rent, internet… “Paid” logs it as an expense and moves the due date.
            </DialogDescription>
          </DialogHeader>
          <AmountField
            amount={amount}
            currency={currency}
            onAmount={setAmount}
            onCurrency={setCurrency}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <Field label="Name" htmlFor="r-name">
              <Input
                id="r-name"
                required
                maxLength={200}
                value={name}
                placeholder="Netflix, rent, iCloud…"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Next payment" htmlFor="r-due">
              <Input
                id="r-due"
                type="date"
                required
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid gap-1.5">
            <Label>Repeats</Label>
            <div role="radiogroup" aria-label="Repeats" className="flex gap-1.5">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={period === p.id}
                  onClick={() => setPeriod(p.id)}
                  className={cn(
                    "flex-1 rounded-lg border px-3 py-1.5 text-sm transition",
                    period === p.id
                      ? "border-primary bg-primary/10 font-medium"
                      : "bg-muted/50 text-muted-foreground hover:bg-muted",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <CategoryPicker value={category} onChange={setCategory} />
          <Field label="Link (manage or cancel)" htmlFor="r-url">
            <Input
              id="r-url"
              type="url"
              maxLength={1000}
              value={url}
              placeholder="https://"
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>
          <DialogFooter className="gap-2 sm:justify-between">
            {item ? (
              <DeleteButton
                onClick={() =>
                  confirm(`Delete “${item.name}”? Payments already logged stay.`) &&
                  del.mutate(item.id, { onSuccess: () => onOpenChange(false) })
                }
              />
            ) : (
              <span />
            )}
            <Button type="submit" disabled={save.isPending || parse(amount) <= 0}>
              {item ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
