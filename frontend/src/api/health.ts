import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  api,
  ApiError,
  unwrap,
  type HealthRecordIn,
  type WeightIn,
  type WorkoutIn,
} from "./client";

const hk = {
  all: ["health-log"] as const,
  weight: ["health-log", "weight"] as const,
  workouts: ["health-log", "workouts"] as const,
  records: ["health-log", "records"] as const,
};

export const fileUrl = (id: number) => `/api/health-log/files/${id}`;

export function useWeight() {
  return useQuery({
    queryKey: hk.weight,
    queryFn: async () => unwrap(await api.GET("/health-log/weight")),
  });
}

export function useWorkouts() {
  return useQuery({
    queryKey: hk.workouts,
    queryFn: async () => unwrap(await api.GET("/health-log/workouts")),
  });
}

export function useHealthRecords() {
  return useQuery({
    queryKey: hk.records,
    queryFn: async () => unwrap(await api.GET("/health-log/records")),
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: hk.all });
}

async function upload(parent: "weight" | "records", id: number, file: File) {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`/api/health-log/${parent}/${id}/files`, {
    method: "POST",
    body,
    credentials: "include",
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    throw new ApiError(res.status, typeof detail === "string" ? detail : `Error ${res.status}`);
  }
}

/** The entry is already saved here, so a failed file is reported without failing the save. */
async function uploadAll(parent: "weight" | "records", id: number, files: File[]) {
  for (const file of files) {
    try {
      await upload(parent, id, file);
    } catch (e) {
      const why = e instanceof ApiError ? e.message : "the upload failed";
      toast.error(`Saved, but “${file.name}” was not attached: ${why}`);
    }
  }
}

export function useSaveWeight() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ day, data, files }: { day: string; data: WeightIn; files: File[] }) => {
      const w = unwrap(
        await api.PUT("/health-log/weight/{day}", { params: { path: { day } }, body: data }),
      );
      await uploadAll("weight", w.id, files);
    },
    onSettled: refresh,
  });
}

export function useSaveRecord() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      id,
      data,
      files,
    }: {
      id?: number;
      data: HealthRecordIn;
      files: File[];
    }) => {
      const r = id
        ? unwrap(
            await api.PUT("/health-log/records/{item_id}", {
              params: { path: { item_id: id } },
              body: data,
            }),
          )
        : unwrap(await api.POST("/health-log/records", { body: data }));
      await uploadAll("records", r.id, files);
    },
    onSettled: refresh,
  });
}

export function useSaveWorkout() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: WorkoutIn }) =>
      id
        ? unwrap(
            await api.PUT("/health-log/workouts/{item_id}", {
              params: { path: { item_id: id } },
              body: data,
            }),
          )
        : unwrap(await api.POST("/health-log/workouts", { body: data })),
    onSuccess: refresh,
  });
}

export function useDeleteHealthItem() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ what, id }: { what: "weight" | "workout" | "record"; id: number }) => {
      const params = { params: { path: { item_id: id } } };
      if (what === "weight") unwrap(await api.DELETE("/health-log/weight/{item_id}", params));
      else if (what === "workout")
        unwrap(await api.DELETE("/health-log/workouts/{item_id}", params));
      else unwrap(await api.DELETE("/health-log/records/{item_id}", params));
    },
    onSuccess: refresh,
  });
}

export function useDeleteHealthFile() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/health-log/files/{file_id}", { params: { path: { file_id: id } } }),
      ),
    onSuccess: refresh,
  });
}
