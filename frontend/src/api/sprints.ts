import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { todayISO } from "@/lib/dates";

import { api, type SprintTarget, unwrap } from "./client";

const sk = {
  all: ["dashboard", "sprint"] as const,
  current: (today: string) => ["dashboard", "sprint", "current", today] as const,
  list: ["dashboard", "sprint", "list"] as const,
  one: (id: number) => ["dashboard", "sprint", "one", id] as const,
  prefs: ["dashboard", "sprint", "prefs"] as const,
};

const fail = (e: Error) => toast.error(e.message || "Couldn't update the sprint");

/** Everything a sprint change can affect: the sprint, boards (badges), Today. */
function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      [sk.all, ["dashboard", "board"], ["dashboard", "boards"], ["dashboard", "today"]].map(
        (queryKey) => qc.invalidateQueries({ queryKey }),
      ),
    );
}

export function useCurrentSprint(today = todayISO()) {
  return useQuery({
    queryKey: sk.current(today),
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/sprints/current", { params: { query: { today } } })),
  });
}

export function useSprints(today = todayISO()) {
  return useQuery({
    queryKey: sk.list,
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/sprints", { params: { query: { today } } })),
  });
}

export function useSprint(id: number | null, today = todayISO()) {
  return useQuery({
    queryKey: sk.one(id ?? 0),
    enabled: id !== null,
    queryFn: async () =>
      unwrap(
        await api.GET("/dashboard/sprints/{sprint_id}", {
          params: { path: { sprint_id: id ?? 0 }, query: { today } },
        }),
      ),
  });
}

export function useUpdateSprint() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id: number; goal?: string; starts_on?: string }) =>
      unwrap(
        await api.PATCH("/dashboard/sprints/{sprint_id}", {
          params: { path: { sprint_id: id }, query: { today: todayISO() } },
          body,
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

/** Put a task into this sprint, the next one, or back to the backlog. */
export function usePlanTask() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, target }: { id: number; target: SprintTarget }) =>
      unwrap(
        await api.PUT("/dashboard/sprints/tasks/{task_id}", {
          params: { path: { task_id: id }, query: { today: todayISO() } },
          body: { target },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

/** Create a task in a project's "To do" and plan it straight away. */
export function useAddSprintTask() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (body: { board_id: number; title: string; target: "current" | "next" }) =>
      unwrap(
        await api.POST("/dashboard/sprints/tasks", {
          params: { query: { today: todayISO() } },
          body,
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

export function useSprintPrefs() {
  return useQuery({
    queryKey: sk.prefs,
    queryFn: async () => unwrap(await api.GET("/dashboard/sprints/prefs")),
  });
}

export function useSetSprintPrefs() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (planning_weekday: number) =>
      unwrap(await api.PUT("/dashboard/sprints/prefs", { body: { planning_weekday } })),
    onSuccess: refresh,
    onError: fail,
  });
}

/** Move a task to its board's "in progress" column. */
export function useStartTask() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.POST("/dashboard/sprints/tasks/{task_id}/start", {
          params: { path: { task_id: id } },
        }),
      ),
    onSuccess: refresh,
    onError: fail,
  });
}

/** Open tasks of every project that aren't in this sprint or the next. */
export function useBacklog(enabled: boolean, today = todayISO()) {
  return useQuery({
    queryKey: [...sk.all, "backlog", today],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/sprints/backlog", { params: { query: { today } } })),
  });
}
