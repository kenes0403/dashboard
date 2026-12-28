import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { todayISO } from "@/lib/dates";

import { api, unwrap, type CertIn, type CertPatch, type CertStep } from "./client";

const ck = {
  all: ["education", "certs"] as const,
  board: (today: string) => ["education", "certs", "board", today] as const,
  templates: ["education", "certs", "templates"] as const,
};

const fail = (e: Error) => toast.error(e.message || "Couldn't save");

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ck.all });
}

export function useCertBoard(today = todayISO()) {
  return useQuery({
    queryKey: ck.board(today),
    queryFn: async () =>
      unwrap(await api.GET("/education/certs", { params: { query: { today } } })),
  });
}

export function useCertTemplates() {
  return useQuery({
    queryKey: ck.templates,
    queryFn: async () => unwrap(await api.GET("/education/certs/templates")),
    staleTime: Infinity,
  });
}

export function useSaveCert() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: number; body: CertIn | CertPatch }) =>
      id === undefined
        ? unwrap(
            await api.POST("/education/certs", {
              params: { query: { today: todayISO() } },
              body: body as CertIn,
            }),
          )
        : unwrap(
            await api.PATCH("/education/certs/{cert_id}", {
              params: { path: { cert_id: id }, query: { today: todayISO() } },
              body,
            }),
          ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useDeleteCert() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/education/certs/{cert_id}", { params: { path: { cert_id: id } } })),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useAddStep() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      certId,
      title,
      kind,
    }: {
      certId: number;
      title: string;
      kind?: CertStep["kind"];
    }) =>
      unwrap(
        await api.POST("/education/certs/{cert_id}/steps", {
          params: { path: { cert_id: certId } },
          body: { title, kind: kind ?? "other" },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useUpdateStep() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, done, title }: { id: number; done?: boolean; title?: string }) =>
      unwrap(
        await api.PATCH("/education/certs/steps/{step_id}", {
          params: { path: { step_id: id }, query: { today: todayISO() } },
          body: { ...(done !== undefined && { done }), ...(title !== undefined && { title }) },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useDeleteStep() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/education/certs/steps/{step_id}", {
          params: { path: { step_id: id } },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useOrderSteps() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ certId, ids }: { certId: number; ids: number[] }) =>
      unwrap(
        await api.PUT("/education/certs/{cert_id}/steps/order", {
          params: { path: { cert_id: certId } },
          body: { ids },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useOrderPath() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ pathId, ids }: { pathId: number; ids: number[] }) =>
      unwrap(
        await api.PUT("/education/certs/paths/{path_id}/order", {
          params: { path: { path_id: pathId } },
          body: { ids },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useCreatePath() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: { name: string; description?: string; color?: string }) =>
      unwrap(await api.POST("/education/certs/paths", { body })),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useDeletePath() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/education/certs/paths/{path_id}", { params: { path: { path_id: id } } }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useApplyTemplate() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (key: string) =>
      unwrap(await api.POST("/education/certs/templates/{key}", { params: { path: { key } } })),
    onSuccess: refresh,
    onError: fail,
  });
}
