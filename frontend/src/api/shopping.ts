import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type S } from "./client";

export type ShoppingList = S["ShoppingList"];
export type ShopItem = S["ItemOut"];
export type ShopStore = S["StoreOut"];
type ItemPatch = S["ItemPatch"];

const key = ["shopping"] as const;

export function useShopping() {
  return useQuery({
    queryKey: key,
    // the other person may be adding things from their phone
    refetchInterval: 20_000,
    queryFn: async () => unwrap(await api.GET("/shopping")),
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: key });
}

export function useAddItem() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: S["ItemIn"]) => unwrap(await api.POST("/shopping/items", { body })),
    onSettled: refresh,
  });
}

/** Optimistic: ticking off in the store must feel instant. */
export function useUpdateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: ItemPatch }) =>
      unwrap(
        await api.PATCH("/shopping/items/{item_id}", {
          params: { path: { item_id: id } },
          body: patch,
        }),
      ),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ShoppingList>(key);
      if (prev)
        qc.setQueryData<ShoppingList>(key, {
          ...prev,
          items: prev.items.map((i) =>
            i.id === id
              ? {
                  ...i,
                  ...(patch as Partial<ShopItem>),
                  done_at:
                    patch.done === undefined
                      ? i.done_at
                      : patch.done
                        ? new Date().toISOString()
                        : null,
                }
              : i,
          ),
        });
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteItem() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/shopping/items/{item_id}", { params: { path: { item_id: id } } })),
    onSettled: refresh,
  });
}

export function useClearBought() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (store_id: number | null) =>
      unwrap(await api.POST("/shopping/clear", { body: { store_id } })),
    onSettled: refresh,
  });
}

export function useSaveStore() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, name, color }: { id?: number; name: string; color: string }) =>
      unwrap(
        id
          ? await api.PATCH("/shopping/stores/{store_id}", {
              params: { path: { store_id: id } },
              body: { name, color },
            })
          : await api.POST("/shopping/stores", { body: { name, color } }),
      ),
    onSettled: refresh,
  });
}

export function useDeleteStore() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/shopping/stores/{store_id}", { params: { path: { store_id: id } } }),
      ),
    onSettled: refresh,
  });
}
