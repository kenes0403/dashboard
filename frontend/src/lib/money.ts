import type { Currency } from "@/api/client";

export const CURRENCIES: { value: Currency; label: string }[] = [
  { value: "KZT", label: "₸ KZT" },
  { value: "USD", label: "$ USD" },
  { value: "EUR", label: "€ EUR" },
  { value: "RUB", label: "₽ RUB" },
];

export const fmtMoney = (v: number, currency: Currency, compact = false) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: compact || Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: compact ? 1 : 2,
    notation: compact ? "compact" : "standard",
  }).format(v);

/** "15 000", "15,000", "99.90" and "99,90" → number; null when it isn't a positive amount. */
export function parseMoney(s: string): number | null {
  let t = s.replace(/\s/g, "");
  t = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t) ? t.replaceAll(",", "") : t.replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n < 1e12 ? n : null;
}
