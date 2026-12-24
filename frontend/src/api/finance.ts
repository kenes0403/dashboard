import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  api,
  unwrap,
  type Currency,
  type ExpenseIn,
  type ExpensePatch,
  type RecurringIn,
  type RecurringPatch,
} from "./client";

const fk = {
  rate: ["finance", "rate"] as const,
  expenses: (month: string) => ["finance", "expenses", month] as const,
  recurring: ["finance", "recurring"] as const,
  summary: (month: string, currency: Currency) => ["finance", "summary", month, currency] as const,
};

/** Any money change moves totals: refresh everything under "finance". */
const refresh = (qc: QueryClient) => qc.invalidateQueries({ queryKey: ["finance"] });

export function useRate() {
  return useQuery({
    queryKey: fk.rate,
    queryFn: async () => unwrap(await api.GET("/finance/rate")),
    staleTime: 30 * 60_000,
  });
}

export function useSetRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (usd_kzt: number | null) =>
      unwrap(
        usd_kzt === null
          ? await api.DELETE("/finance/rate")
          : await api.PUT("/finance/rate", { body: { usd_kzt } }),
      ),
    onSuccess: (r) => {
      refresh(qc);
      toast.success(
        r.source === "manual" ? "Rate set for today" : "Back to the National Bank rate",
      );
    },
  });
}

export function useExpenses(month: string) {
  return useQuery({
    queryKey: fk.expenses(month),
    queryFn: async () =>
      unwrap(await api.GET("/finance/expenses", { params: { query: { month } } })),
  });
}

export function useSummary(month: string, currency: Currency) {
  return useQuery({
    queryKey: fk.summary(month, currency),
    queryFn: async () =>
      unwrap(await api.GET("/finance/summary", { params: { query: { month, currency } } })),
    placeholderData: (prev) => prev,
  });
}

export function useSaveExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: ExpenseIn }) =>
      id
        ? unwrap(
            await api.PATCH("/finance/expenses/{eid}", {
              params: { path: { eid: id } },
              body: data as ExpensePatch,
            }),
          )
        : unwrap(await api.POST("/finance/expenses", { body: data })),
    onSuccess: () => refresh(qc),
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/finance/expenses/{eid}", { params: { path: { eid: id } } })),
    onSuccess: () => refresh(qc),
  });
}

export function useRecurring() {
  return useQuery({
    queryKey: fk.recurring,
    queryFn: async () => unwrap(await api.GET("/finance/subscriptions")),
  });
}

export function useSaveRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: RecurringIn }) =>
      id
        ? unwrap(
            await api.PATCH("/finance/subscriptions/{sid}", {
              params: { path: { sid: id } },
              body: data as RecurringPatch,
            }),
          )
        : unwrap(await api.POST("/finance/subscriptions", { body: data })),
    onSuccess: () => refresh(qc),
  });
}

export function useToggleRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: number; active: boolean }) =>
      unwrap(
        await api.PATCH("/finance/subscriptions/{sid}", {
          params: { path: { sid: id } },
          body: { active },
        }),
      ),
    onSuccess: () => refresh(qc),
  });
}

export function useDeleteRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/finance/subscriptions/{sid}", { params: { path: { sid: id } } })),
    onSuccess: () => refresh(qc),
  });
}

export function usePayRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.POST("/finance/subscriptions/{sid}/pay", { params: { path: { sid: id } } })),
    onSuccess: (r) => {
      refresh(qc);
      toast.success(`${r.expense.title}: paid, next payment ${r.subscription.next_due}`);
    },
  });
}
