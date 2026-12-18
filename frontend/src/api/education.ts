import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { todayISO } from "@/lib/dates";

import {
  api,
  unwrap,
  type LearningBulkIn,
  type LearningResource,
  type LearningResourceIn,
  type LearningResourcePatch,
  type LearningStatus,
} from "./client";

const ek = {
  all: ["education"] as const,
  list: ["education", "resources"] as const,
  stats: (today: string) => ["education", "stats", today] as const,
};

export function useResources() {
  return useQuery({
    queryKey: ek.list,
    queryFn: async () => unwrap(await api.GET("/education/resources")),
  });
}

export function useEducationStats(today = todayISO()) {
  return useQuery({
    queryKey: ek.stats(today),
    queryFn: async () =>
      unwrap(await api.GET("/education/stats", { params: { query: { today } } })),
  });
}

/** Refresh the board and the stats after any change. */
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ek.all });
}

export function useSaveResource() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id?: number;
      data: LearningResourceIn | LearningResourcePatch;
    }) => {
      const query = { today: todayISO() };
      return id
        ? unwrap(
            await api.PATCH("/education/resources/{rid}", {
              params: { path: { rid: id }, query },
              body: data as LearningResourcePatch,
            }),
          )
        : unwrap(
            await api.POST("/education/resources", {
              params: { query },
              body: data as LearningResourceIn,
            }),
          );
    },
    onSuccess: (r, { id }) => {
      if (!id) toast.success(`“${r.title}” added`);
      return refresh();
    },
  });
}

export function useBulkAdd() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: LearningBulkIn) =>
      unwrap(await api.POST("/education/resources/bulk", { body })),
    onSuccess: (added) => {
      toast.success(
        added.length
          ? `Added ${added.length} ${added.length === 1 ? "resource" : "resources"}`
          : "Nothing new: those are already on your list",
      );
      return refresh();
    },
  });
}

export function useDeleteResource() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/education/resources/{rid}", { params: { path: { rid: id } } })),
    onSuccess: refresh,
  });
}

/** Drop a card into a column at an index; the board is updated optimistically. */
export function useMoveResource() {
  const qc = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      index,
    }: {
      id: number;
      status: LearningStatus;
      index: number;
      optimistic: LearningResource[];
    }) =>
      unwrap(
        await api.POST("/education/resources/{rid}/move", {
          params: { path: { rid: id }, query: { today: todayISO() } },
          body: { status, index },
        }),
      ),
    onMutate: ({ optimistic }) => {
      qc.setQueryData(ek.list, optimistic);
    },
    onSuccess: (r, { status }) => {
      if (status === "done") toast.success(`Finished “${r.title}” 🎓`);
    },
    onSettled: refresh,
  });
}

export function useSetProgress() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, value }: { id: number; value: number; before: LearningStatus }) =>
      unwrap(
        await api.PUT("/education/resources/{rid}/progress", {
          params: { path: { rid: id }, query: { today: todayISO() } },
          body: { value },
        }),
      ),
    onSuccess: (r, { before }) => {
      if (r.status === "done" && before !== "done") toast.success(`Finished “${r.title}” 🎓`);
      return refresh();
    },
  });
}
