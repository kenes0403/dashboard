import { useState, type FormEvent } from "react";

import type { FinanceSummary, Transaction, TransactionKind, Wish } from "@/api/client";
import {
  useBuyWish,
  useDeleteTransaction,
  useDeleteWish,
  useSaveTransaction,
  useSaveWish,
} from "@/api/finance";
import { FormFooter, Pill } from "@/components/formbits";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/dates";
import { parseMoney } from "@/lib/money";

const SUGGESTED: Record<TransactionKind, string[]> = {
  expense: [
    "Food",
    "Cafes",
    "Transport",
    "Housing",
    "Health",
    "Sport",
    "Clothes",
    "Entertainment",
    "Subscriptions",
  ],
  income: ["Salary", "Freelance", "Gift", "Refund"],
};

type Used = FinanceSummary["categories"];

function CategoryField({
  kind,
  used,
  value,
  onChange,
}: {
  kind: TransactionKind;
  used: Used;
  value: string;
  onChange: (v: string) => void;
}) {
  const options = [...new Set([...(used[kind] ?? []), ...SUGGESTED[kind]])].slice(0, 12);
  return (
    <div className="grid gap-2">
      <Label htmlFor="f-cat">Category</Label>
      <Input
        id="f-cat"
        required
        maxLength={60}
        value={value}
        placeholder="Pick one or type your own"
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5">
        {options.map((c) => (
          <Pill key={c} active={value === c} onClick={() => onChange(c)}>
            {c}
          </Pill>
        ))}
      </div>
    </div>
  );
}

function AmountAndDay({
  amount,
  onAmount,
  day,
  onDay,
  currency,
}: {
  amount: string;
  onAmount: (v: string) => void;
  day: string;
  onDay: (v: string) => void;
  currency: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="grid gap-2">
        <Label htmlFor="f-amount">Amount, {currency}</Label>
        <Input
          id="f-amount"
          required
          autoFocus
          inputMode="decimal"
          value={amount}
          placeholder="5000"
          aria-invalid={amount !== "" && parseMoney(amount) === null}
          onChange={(e) => onAmount(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="f-day">Date</Label>
        <Input
          id="f-day"
          type="date"
          required
          value={day}
          onChange={(e) => onDay(e.target.value)}
        />
      </div>
    </div>
  );
}

export function TransactionDialog({
  transaction: t,
  kind: initialKind = "expense",
  day: initialDay,
  summary,
  onClose,
}: {
  transaction?: Transaction;
  kind?: TransactionKind;
  day?: string;
  summary: FinanceSummary;
  onClose: () => void;
}) {
  const save = useSaveTransaction();
  const del = useDeleteTransaction();
  const [kind, setKind] = useState<TransactionKind>(t?.kind ?? initialKind);
  const [amount, setAmount] = useState(t ? String(t.amount) : "");
  const [day, setDay] = useState(t?.day ?? initialDay ?? todayISO());
  const [category, setCategory] = useState(t?.category ?? "");
  const [note, setNote] = useState(t?.note ?? "");
  const value = parseMoney(amount);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        id: t?.id,
        data: { kind, amount: value!, day, category: category.trim(), note: note || null },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t ? `Edit ${t.kind}` : `New ${kind}`}</DialogTitle>
            <DialogDescription className="sr-only">Amount, date and category</DialogDescription>
          </DialogHeader>
          <div className="flex gap-1.5">
            {(["expense", "income"] as const).map((k) => (
              <Pill
                key={k}
                active={kind === k}
                onClick={() => {
                  if (k === kind) return;
                  setKind(k);
                  setCategory("");
                }}
              >
                {k === "expense" ? "Expense" : "Income"}
              </Pill>
            ))}
          </div>
          <AmountAndDay
            amount={amount}
            onAmount={setAmount}
            day={day}
            onDay={setDay}
            currency={summary.currency}
          />
          <CategoryField
            kind={kind}
            used={summary.categories}
            value={category}
            onChange={setCategory}
          />
          <div className="grid gap-2">
            <Label htmlFor="f-note">Note</Label>
            <Input
              id="f-note"
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <FormFooter
            submit={t ? "Save" : "Add"}
            disabled={save.isPending || value === null || !category.trim() || !day}
            onDelete={
              t &&
              (() => {
                if (confirm("Delete this transaction?")) del.mutate(t.id, { onSuccess: onClose });
              })
            }
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function WishDialog({
  wish,
  currency,
  onClose,
}: {
  wish?: Wish;
  currency: string;
  onClose: () => void;
}) {
  const save = useSaveWish();
  const del = useDeleteWish();
  const [title, setTitle] = useState(wish?.title ?? "");
  const [price, setPrice] = useState(wish?.price ? String(wish.price) : "");
  const [url, setUrl] = useState(wish?.url ?? "");
  const [note, setNote] = useState(wish?.note ?? "");
  const value = parseMoney(price);
  const badPrice = price.trim() !== "" && value === null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        id: wish?.id,
        data: { title: title.trim(), price: value, url: url.trim() || null, note: note || null },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{wish ? "Edit item" : "Want to buy"}</DialogTitle>
            <DialogDescription>
              Once you press “Bought”, it turns into an expense automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="b-title">What</Label>
            <Input
              id="b-title"
              required
              autoFocus={!wish}
              maxLength={300}
              value={title}
              placeholder="Running shoes"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="b-price">Expected price, {currency}</Label>
              <Input
                id="b-price"
                inputMode="decimal"
                value={price}
                aria-invalid={badPrice}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="b-url">Link</Label>
              <Input
                id="b-url"
                type="url"
                maxLength={1000}
                value={url}
                placeholder="https://"
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="b-note">Note</Label>
            <Textarea id="b-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <FormFooter
            submit={wish ? "Save" : "Add"}
            disabled={save.isPending || !title.trim() || badPrice}
            onDelete={
              wish &&
              (() => {
                if (confirm(`Delete “${wish.title}” from the list?`))
                  del.mutate(wish.id, { onSuccess: onClose });
              })
            }
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BuyDialog({
  wish,
  summary,
  onClose,
}: {
  wish: Wish;
  summary: FinanceSummary;
  onClose: () => void;
}) {
  const buy = useBuyWish();
  const [amount, setAmount] = useState(wish.price ? String(wish.price) : "");
  const [day, setDay] = useState(todayISO());
  const [category, setCategory] = useState("");
  const value = parseMoney(amount);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    buy.mutate(
      { id: wish.id, data: { amount: value!, day, category: category.trim() } },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Bought: {wish.title}</DialogTitle>
            <DialogDescription>
              Adds an expense. Delete that expense to put the item back on the list.
            </DialogDescription>
          </DialogHeader>
          <AmountAndDay
            amount={amount}
            onAmount={setAmount}
            day={day}
            onDay={setDay}
            currency={summary.currency}
          />
          <CategoryField
            kind="expense"
            used={summary.categories}
            value={category}
            onChange={setCategory}
          />
          <FormFooter
            submit="Add expense"
            disabled={buy.isPending || value === null || !category.trim() || !day}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
