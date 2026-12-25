import {
  Award,
  Baby,
  BadgeDollarSign,
  BookOpen,
  Briefcase,
  Bus,
  Clapperboard,
  Gift,
  HeartPulse,
  Home,
  Package,
  Plane,
  Laptop,
  LineChart,
  Repeat,
  Undo2,
  ShoppingBag,
  ShoppingBasket,
  UtensilsCrossed,
  Zap,
  type LucideIcon,
} from "lucide-react";

import type { Currency, EntryKind, RecurringPeriod, SpendCategory } from "@/api/client";

/** Dollars first: the default wallet. */
export const CURRENCIES: { id: Currency; sign: string; label: string }[] = [
  { id: "USD", sign: "$", label: "US dollar" },
  { id: "KZT", sign: "₸", label: "Tenge" },
];

export const CATEGORIES: { id: SpendCategory; label: string; icon: LucideIcon }[] = [
  { id: "housing", label: "Rent & housing", icon: Home },
  { id: "utilities", label: "Utilities & phone", icon: Zap },
  { id: "groceries", label: "Groceries", icon: ShoppingBasket },
  { id: "eating_out", label: "Eating out", icon: UtensilsCrossed },
  { id: "transport", label: "Transport", icon: Bus },
  { id: "subscriptions", label: "Subscriptions", icon: Repeat },
  { id: "health", label: "Health", icon: HeartPulse },
  { id: "education", label: "Education", icon: BookOpen },
  { id: "kids", label: "Kids", icon: Baby },
  { id: "shopping", label: "Shopping", icon: ShoppingBag },
  { id: "travel", label: "Travel", icon: Plane },
  { id: "entertainment", label: "Entertainment", icon: Clapperboard },
  { id: "gifts", label: "Gifts", icon: Gift },
  { id: "other", label: "Other", icon: Package },
];
export const INCOME_CATEGORIES: { id: SpendCategory; label: string; icon: LucideIcon }[] = [
  { id: "salary", label: "Salary", icon: Briefcase },
  { id: "freelance", label: "Freelance", icon: Laptop },
  { id: "bonus", label: "Bonus", icon: Award },
  { id: "investment", label: "Investments", icon: LineChart },
  { id: "refund", label: "Refund", icon: Undo2 },
  { id: "gifts", label: "Gifts", icon: Gift },
  { id: "other", label: "Other", icon: BadgeDollarSign },
];
export const categoriesFor = (kind: EntryKind) =>
  kind === "income" ? INCOME_CATEGORIES : CATEGORIES;

const CAT = Object.fromEntries(
  [...INCOME_CATEGORIES, ...CATEGORIES].map((c) => [c.id, c]),
) as Record<SpendCategory, (typeof CATEGORIES)[number]>;
export const categoryOf = (id: SpendCategory) => CAT[id] ?? CAT.other;

export const PERIODS: { id: RecurringPeriod; label: string; per: string }[] = [
  { id: "monthly", label: "Monthly", per: "/mo" },
  { id: "yearly", label: "Yearly", per: "/yr" },
  { id: "weekly", label: "Weekly", per: "/wk" },
];
export const periodOf = (id: RecurringPeriod) => PERIODS.find((p) => p.id === id) ?? PERIODS[0];

/** `amount` in `currency` → `to`, with `rate` = tenge per 1 USD. */
export function convert(amount: number, currency: Currency, to: Currency, rate: number): number {
  if (currency === to || !rate) return amount;
  return currency === "USD" ? amount * rate : amount / rate;
}

/** $1,234.50 · 523 400 ₸. Tenge has no cents; dollars show cents only when there are any. */
export function money(amount: number, currency: Currency, opts: { compact?: boolean } = {}) {
  const abs = Math.abs(amount);
  const cents = currency === "USD" && !(opts.compact && abs >= 100) && !Number.isInteger(abs);
  const n = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
    notation: opts.compact && abs >= 1_000_000 ? "compact" : "standard",
  }).format(abs);
  const body = currency === "KZT" ? `${n.replace(/,/g, " ")} ₸` : `$${n}`;
  return amount < 0 ? `−${body}` : body;
}

const at = (month: string) => new Date(`${month}-01T12:00:00`);
export const monthLabel = (month: string) =>
  at(month).toLocaleDateString("en-US", { month: "long", year: "numeric" });
export const shortMonth = (month: string) =>
  at(month).toLocaleDateString("en-US", { month: "short" });

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Days until a due date (negative = overdue), in the user's local calendar. */
export function daysUntil(iso: string): number {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((new Date(`${iso}T12:00:00`).getTime() - today.getTime()) / 86_400_000);
}

export function dueLabel(iso: string): string {
  const n = daysUntil(iso);
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} overdue`;
  if (n === 0) return "due today";
  if (n === 1) return "tomorrow";
  if (n < 7) return `in ${n} days`;
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
