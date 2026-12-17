import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, unwrap } from "./client";

const tk = ["tokens"] as const;

export function useTokens(enabled: boolean) {
  return useQuery({
    queryKey: tk,
    queryFn: async () => unwrap(await api.GET("/tokens")),
    enabled,
  });
}

export function useCreateToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => unwrap(await api.POST("/tokens", { body: { name } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: tk }),
    onError: (e) => toast.error(e.message),
  });
}

export function useRevokeToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/tokens/{token_id}", { params: { path: { token_id: id } } })),
    onSuccess: () => {
      toast.success("Token revoked");
      return qc.invalidateQueries({ queryKey: tk });
    },
    onError: (e) => toast.error(e.message),
  });
}
