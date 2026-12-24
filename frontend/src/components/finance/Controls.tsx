import { ArrowDownUp, Check, Landmark, Pencil, RotateCcw } from "lucide-react";
import { useState } from "react";

import type { Currency } from "@/api/client";
import { useRate, useSetRate } from "@/api/finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { CURRENCIES, money } from "./money";

/** $ / ₸ segmented switch. */
export function CurrencyToggle({
  value,
  onChange,
  className,
  size = "md",
}: {
  value: Currency;
  onChange: (c: Currency) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Currency"
      className={cn("inline-flex rounded-full border bg-muted/60 p-0.5", className)}
    >
      {CURRENCIES.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          title={c.label}
          onClick={() => onChange(c.id)}
          className={cn(
            "rounded-full font-semibold tabular-nums transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
            size === "sm" ? "px-2.5 py-0.5 text-xs" : "px-3.5 py-1 text-sm",
            value === c.id
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {c.sign} {c.id}
        </button>
      ))}
    </div>
  );
}

const parse = (s: string) => Number(s.replace(/[\s,]/g, "")) || 0;
const fmtInput = (n: number, c: Currency) =>
  n ? String(Math.round(n * (c === "USD" ? 100 : 1)) / (c === "USD" ? 100 : 1)) : "";

/** Two linked fields, $ ↔ ₸, at today's National Bank rate (editable). */
export function Converter() {
  const rate = useRate();
  const setRate = useSetRate();
  const [from, setFrom] = useState<Currency>("USD");
  const [text, setText] = useState("100");
  const [editing, setEditing] = useState<string | null>(null);
  const r = rate.data?.usd_kzt ?? 0;
  const to: Currency = from === "USD" ? "KZT" : "USD";
  const amount = parse(text);
  const result = r ? (from === "USD" ? amount * r : amount / r) : 0;

  const swap = () => {
    setText(fmtInput(result, to));
    setFrom(to);
  };

  const source =
    rate.data?.source === "manual"
      ? "your rate for today"
      : rate.data?.source === "nbk"
        ? "National Bank of Kazakhstan"
        : rate.data?.source === "er-api"
          ? "market rate (the National Bank was unreachable)"
          : "no rate yet: set one by hand";

  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-soft">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="font-semibold">Converter</h2>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          1 $ = {r ? r.toFixed(2) : "…"} ₸
        </span>
      </div>

      <div className="relative grid grid-cols-[minmax(0,1fr)] gap-1.5">
        <label className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-ring/40">
          <span className="w-10 text-sm font-semibold text-muted-foreground">
            {from === "USD" ? "$" : "₸"}
          </span>
          <input
            aria-label={`Amount in ${from}`}
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full min-w-0 flex-1 bg-transparent text-xl font-semibold tabular-nums outline-none"
          />
          <span className="text-xs text-muted-foreground">{from}</span>
        </label>
        <button
          type="button"
          onClick={swap}
          aria-label="Swap currencies"
          title="Swap"
          className="absolute top-1/2 right-14 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm transition hover:rotate-180 hover:text-foreground"
        >
          <ArrowDownUp className="size-4" />
        </button>
        <div className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2">
          <span className="w-10 text-sm font-semibold text-muted-foreground">
            {to === "USD" ? "$" : "₸"}
          </span>
          <output
            aria-live="polite"
            className="min-w-0 flex-1 truncate text-xl font-semibold tabular-nums"
          >
            {r ? money(result, to).replace(/[$₸]/g, "").trim() : "…"}
          </output>
          <span className="text-xs text-muted-foreground">{to}</span>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Landmark className="size-3.5 shrink-0" />
        {editing === null ? (
          <>
            <span className="min-w-0 flex-1 truncate" title={source}>
              {source}
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Set today's rate"
              title="Set today's rate by hand"
              onClick={() => setEditing(r ? r.toFixed(2) : "")}
            >
              <Pencil />
            </Button>
            {rate.data?.source === "manual" && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Back to the official rate"
                title="Back to the National Bank rate"
                onClick={() => setRate.mutate(null)}
              >
                <RotateCcw />
              </Button>
            )}
          </>
        ) : (
          <form
            className="flex flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const v = parse(editing);
              if (v > 1) setRate.mutate(v, { onSuccess: () => setEditing(null) });
            }}
          >
            <span>1 $ =</span>
            <Input
              autoFocus
              aria-label="Tenge per dollar"
              inputMode="decimal"
              value={editing}
              onChange={(e) => setEditing(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
              className="h-7 w-24 text-xs tabular-nums"
            />
            <span>₸</span>
            <Button size="icon" variant="ghost" className="size-7" aria-label="Save rate">
              <Check />
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
