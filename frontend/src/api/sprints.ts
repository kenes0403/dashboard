import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { todayISO } from "@/lib/dates";

import { api, unwrap } from "./client";

const sk = {
  all: ["dashboard", "sprint"] as const,
  current: (today: string) => ["dashboard", "sprint", "current", today] as const,
  list: ["dashboard", "sprint", "list"] as const,
  one: (id: number) => ["dashboard", "sprint", "one", id] as const,
};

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

export function useSetGoal() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, goal }: { id: number; goal: string }) =>
      unwrap(
        await api.PATCH("/dashboard/sprints/{sprint_id}", {
          params: { path: { sprint_id: id } },
          body: { goal },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Add a task to the current sprint, or send it back to the backlog. */
export function usePlanTask() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ id, inSprint }: { id: number; inSprint: boolean }) =>
      unwrap(
        await api.PUT("/dashboard/sprints/tasks/{task_id}", {
          params: { path: { task_id: id }, query: { today: todayISO() } },
          body: { in_sprint: inSprint },
        }),
      ),
    onSuccess: refresh,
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
  });
}

/** Open tasks of every project that aren't in this sprint. */
export function useBacklog(enabled: boolean, today = todayISO()) {
  return useQuery({
    queryKey: [...sk.all, "backlog", today],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/sprints/backlog", { params: { query: { today } } })),
  });
}
