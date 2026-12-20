import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type BuyIn, type Currency, type TransactionIn, type WishIn } from "./client";

const fk = {
  all: ["finance"] as const,
  summary: (month: string) => ["finance", "summary", month] as const,
  transactions: (month: string) => ["finance", "transactions", month] as const,
  wishes: ["finance", "wishes"] as const,
};

export function useFinanceSummary(month: string) {
  return useQuery({
    queryKey: fk.summary(month),
    queryFn: async () =>
      unwrap(await api.GET("/finance/summary", { params: { query: { month } } })),
    placeholderData: keepPreviousData,
  });
}

export function useTransactions(month: string) {
  return useQuery({
    queryKey: fk.transactions(month),
    queryFn: async () =>
      unwrap(await api.GET("/finance/transactions", { params: { query: { month } } })),
  });
}

export function useWishes() {
  return useQuery({
    queryKey: fk.wishes,
    queryFn: async () => unwrap(await api.GET("/finance/wishes")),
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: fk.all });
}

export function useSaveTransaction() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: TransactionIn }) =>
      id
        ? unwrap(
            await api.PUT("/finance/transactions/{item_id}", {
              params: { path: { item_id: id } },
              body: data,
            }),
          )
        : unwrap(await api.POST("/finance/transactions", { body: data })),
    onSuccess: refresh,
  });
}

export function useDeleteTransaction() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/finance/transactions/{item_id}", {
          params: { path: { item_id: id } },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useSaveWish() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: WishIn }) =>
      id
        ? unwrap(
            await api.PUT("/finance/wishes/{item_id}", {
              params: { path: { item_id: id } },
              body: data,
            }),
          )
        : unwrap(await api.POST("/finance/wishes", { body: data })),
    onSuccess: refresh,
  });
}

export function useDeleteWish() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/finance/wishes/{item_id}", { params: { path: { item_id: id } } })),
    onSuccess: refresh,
  });
}

export function useBuyWish() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: BuyIn }) =>
      unwrap(
        await api.POST("/finance/wishes/{item_id}/buy", {
          params: { path: { item_id: id } },
          body: data,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useSetCurrency() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (currency: Currency) =>
      unwrap(await api.PUT("/finance/settings", { body: { currency } })),
    onSuccess: refresh,
  });
}
