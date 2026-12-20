import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, unwrap, type Application, type ApplicationIn, type ApplicationPatch } from "./client";

const ak = { list: ["applications", "list"] as const };
const interviewsList = ["interviews", "list"] as const;

/** Applications feed daily quotas ("apply to 10 jobs"): refresh habits, checks and Today. */
function refreshQuotas(qc: ReturnType<typeof useQueryClient>) {
  for (const p of ["habits", "checks", "today", "progress"])
    qc.invalidateQueries({ queryKey: ["dashboard", p] });
}

export function useApplications() {
  return useQuery({
    queryKey: ak.list,
    queryFn: async () => unwrap(await api.GET("/applications")),
  });
}

function usePut() {
  const qc = useQueryClient();
  return (a: Application) => {
    qc.setQueryData<Application[]>(ak.list, (old) =>
      old?.some((x) => x.id === a.id)
        ? old.map((x) => (x.id === a.id ? a : x))
        : [a, ...(old ?? [])],
    );
    // a status change can create an interview card
    if (a.interview_id) qc.invalidateQueries({ queryKey: interviewsList });
    refreshQuotas(qc);
  };
}

export function useImportApplications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (csv: string) =>
      unwrap(await api.POST("/applications/import", { body: { csv } })),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ak.list });
      refreshQuotas(qc);
      if (r.interviews.length) qc.invalidateQueries({ queryKey: interviewsList });
      const parts = [`${r.created} new`, `${r.updated} updated`, `${r.unchanged} unchanged`];
      if (r.interviews.length) parts.push(`${r.interviews.length} interview card(s) created`);
      toast.success(`Imported ${r.total} rows: ${parts.join(", ")}`);
      for (const e of r.errors.slice(0, 3)) toast.warning(e);
    },
  });
}

export function useCreateApplication() {
  const put = usePut();
  return useMutation({
    mutationFn: async (body: ApplicationIn) => unwrap(await api.POST("/applications", { body })),
    onSuccess: put,
  });
}

export function useUpdateApplication() {
  const put = usePut();
  return useMutation({
    mutationFn: async ({ id, body }: { id: number; body: ApplicationPatch }) =>
      unwrap(await api.PATCH("/applications/{aid}", { params: { path: { aid: id } }, body })),
    onSuccess: put,
  });
}

export function useStartInterview() {
  const put = usePut();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.POST("/applications/{aid}/interview", { params: { path: { aid: id } } })),
    onSuccess: put,
  });
}

export function useDeleteApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/applications/{aid}", { params: { path: { aid: id } } })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ak.list });
      refreshQuotas(qc);
    },
  });
}
