import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { todayISO } from "@/lib/dates";

import {
  api,
  unwrap,
  type BoardDetail,
  type BoardIn,
  type BoardPatch,
  type HabitIn,
  type MetricIn,
  type Task,
  type TaskPatch,
  type Todo,
} from "./client";

export const qk = {
  metrics: ["dashboard", "metrics"] as const,
  entries: (start: string, end: string) => ["dashboard", "entries", start, end] as const,
  habits: (today: string) => ["dashboard", "habits", today] as const,
  checks: (start: string, end: string) => ["dashboard", "checks", start, end] as const,
  boards: ["dashboard", "boards"] as const,
  board: (id: number) => ["dashboard", "board", id] as const,
  today: (today: string) => ["dashboard", "today", today] as const,
};

const invalidate = (qc: QueryClient, ...prefixes: string[]) =>
  Promise.all(prefixes.map((p) => qc.invalidateQueries({ queryKey: ["dashboard", p] })));

// ------------------------------ metrics ------------------------------

export function useMetrics() {
  return useQuery({
    queryKey: qk.metrics,
    queryFn: async () => unwrap(await api.GET("/dashboard/metrics")),
  });
}

export function useEntries(start: string, end: string) {
  return useQuery({
    queryKey: qk.entries(start, end),
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/metrics/entries", { params: { query: { start, end } } })),
  });
}

export function useSaveMetric() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: MetricIn }) =>
      id
        ? unwrap(
            await api.PATCH("/dashboard/metrics/{metric_id}", {
              params: { path: { metric_id: id } },
              body: data,
            }),
          )
        : unwrap(await api.POST("/dashboard/metrics", { body: data })),
    onSuccess: () => invalidate(qc, "metrics", "today"),
  });
}

export function useDeleteMetric() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/dashboard/metrics/{metric_id}", { params: { path: { metric_id: id } } }),
      ),
    onSuccess: () => invalidate(qc, "metrics", "entries", "today"),
  });
}

export function useSetEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      metricId,
      day,
      value,
    }: {
      metricId: number;
      day: string;
      value: number | null;
    }) => {
      const path = { metric_id: metricId, day };
      if (value === null) {
        unwrap(
          await api.DELETE("/dashboard/metrics/{metric_id}/entries/{day}", { params: { path } }),
        );
      } else {
        unwrap(
          await api.PUT("/dashboard/metrics/{metric_id}/entries/{day}", {
            params: { path },
            body: { value },
          }),
        );
      }
    },
    // a metric can drive a habit, so its check, streak and XP may move too
    onSuccess: () => invalidate(qc, "entries", "today", "habits", "checks", "progress"),
  });
}

// ------------------------------ habits ------------------------------

/** XP, level, perfect days and badges. */
export function useHabitProgress(today = todayISO()) {
  return useQuery({
    queryKey: ["dashboard", "progress", today],
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/habits/progress", { params: { query: { today } } })),
  });
}

export function useHabits(today = todayISO()) {
  return useQuery({
    queryKey: qk.habits(today),
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/habits", { params: { query: { today } } })),
  });
}

export function useChecks(start: string, end: string) {
  return useQuery({
    queryKey: qk.checks(start, end),
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/habits/checks", { params: { query: { start, end } } })),
  });
}

export function useSaveHabit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id?: number; data: HabitIn }) => {
      const query = { today: todayISO() };
      return id
        ? unwrap(
            await api.PATCH("/dashboard/habits/{habit_id}", {
              params: { path: { habit_id: id }, query },
              body: data,
            }),
          )
        : unwrap(await api.POST("/dashboard/habits", { params: { query }, body: data }));
    },
    onSuccess: () => invalidate(qc, "habits", "today", "progress"),
  });
}

export function useDeleteHabit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/dashboard/habits/{habit_id}", { params: { path: { habit_id: id } } }),
      ),
    onSuccess: () => invalidate(qc, "habits", "checks", "today", "progress"),
  });
}

export function useToggleCheck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ habitId, day, done }: { habitId: number; day: string; done: boolean }) => {
      const params = { path: { habit_id: habitId, day } };
      unwrap(
        done
          ? await api.PUT("/dashboard/habits/{habit_id}/checks/{day}", { params })
          : await api.DELETE("/dashboard/habits/{habit_id}/checks/{day}", { params }),
      );
    },
    onSuccess: () => invalidate(qc, "habits", "checks", "today", "progress"),
  });
}

/** Log how many of a quota habit were done that day (hand-counted quotas only). */
export function useSetHabitCount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ habitId, day, count }: { habitId: number; day: string; count: number }) =>
      unwrap(
        await api.PUT("/dashboard/habits/{habit_id}/count/{day}", {
          params: { path: { habit_id: habitId, day } },
          body: { count },
        }),
      ),
    onSuccess: () => invalidate(qc, "habits", "checks", "today", "progress"),
  });
}

// ------------------------------ kanban ------------------------------

/** Projects (boards) with open / done / overdue counts. */
export function useBoards() {
  const today = todayISO();
  return useQuery({
    queryKey: qk.boards,
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/boards", { params: { query: { today } } })),
  });
}

export function useCreateBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: BoardIn) => unwrap(await api.POST("/dashboard/boards", { body })),
    onSuccess: () => invalidate(qc, "boards"),
  });
}

export function useUpdateBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: BoardPatch }) =>
      unwrap(
        await api.PATCH("/dashboard/boards/{board_id}", {
          params: { path: { board_id: id } },
          body: patch,
        }),
      ),
    onSuccess: () => invalidate(qc, "boards", "board", "today"),
  });
}

export function useDeleteBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/dashboard/boards/{board_id}", { params: { path: { board_id: id } } }),
      ),
    onSuccess: () => invalidate(qc, "boards", "today"),
  });
}

export function useBoard(id: number | undefined) {
  return useQuery({
    queryKey: qk.board(id ?? 0),
    enabled: id !== undefined,
    queryFn: async () =>
      unwrap(
        await api.GET("/dashboard/boards/{board_id}", { params: { path: { board_id: id! } } }),
      ),
  });
}

let tempId = -1;

/** Create a task; it shows at the bottom of its column right away. */
export function useCreateTask(boardId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { column_id: number; title: string }) =>
      unwrap(await api.POST("/dashboard/tasks", { body })),
    onMutate: async (body) => {
      const key = qk.board(boardId);
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<BoardDetail>(key);
      if (previous) {
        const now = new Date().toISOString();
        const temp: Task = {
          id: tempId--,
          column_id: body.column_id,
          title: body.title,
          description: null,
          priority: 0,
          due_date: null,
          position: Number.MAX_SAFE_INTEGER,
          completed_at: null,
          created_at: now,
        } as Task;
        qc.setQueryData<BoardDetail>(key, {
          ...previous,
          columns: previous.columns.map((c) =>
            c.id === body.column_id ? { ...c, tasks: [...(c.tasks ?? []), temp] } : c,
          ),
        });
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(qk.board(boardId), ctx.previous);
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: qk.board(boardId) }),
        invalidate(qc, "today", "boards"),
      ]),
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: TaskPatch }) =>
      unwrap(
        await api.PATCH("/dashboard/tasks/{task_id}", {
          params: { path: { task_id: id } },
          body: patch,
        }),
      ),
    onSuccess: () => invalidate(qc, "board", "boards", "today"),
  });
}

/** Move a task to its own board's done column (works from any page). */
export function useCompleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.POST("/dashboard/tasks/{task_id}/complete", {
          params: { path: { task_id: id } },
        }),
      ),
    onSuccess: () => invalidate(qc, "board", "boards", "today"),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/dashboard/tasks/{task_id}", { params: { path: { task_id: id } } })),
    onSuccess: () => invalidate(qc, "board", "boards", "today"),
  });
}

type MoveArgs = {
  boardId: number;
  taskId: number;
  columnId: number;
  afterTaskId: number | null;
  beforeTaskId: number | null;
  /** Board state with the card already moved, applied optimistically. */
  optimistic: BoardDetail;
};

/** Drag-n-drop move with optimistic update and rollback on error. */
export function useMoveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: MoveArgs): Promise<Task> =>
      unwrap(
        await api.POST("/dashboard/tasks/{task_id}/move", {
          params: { path: { task_id: a.taskId } },
          body: {
            column_id: a.columnId,
            after_task_id: a.afterTaskId,
            before_task_id: a.beforeTaskId,
          },
        }),
      ),
    onMutate: async (a) => {
      const key = qk.board(a.boardId);
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<BoardDetail>(key);
      qc.setQueryData(key, a.optimistic);
      return { previous };
    },
    onError: (_e, a, ctx) => {
      if (ctx?.previous) qc.setQueryData(qk.board(a.boardId), ctx.previous);
    },
    onSettled: (_d, _e, a) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: qk.board(a.boardId) }),
        invalidate(qc, "today", "boards"),
      ]),
  });
}

export function useCreateColumn(boardId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      unwrap(
        await api.POST("/dashboard/boards/{board_id}/columns", {
          params: { path: { board_id: boardId } },
          body: { name },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.board(boardId) }),
  });
}

export function useUpdateColumn(boardId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: number;
      patch: { name?: string; is_done?: boolean; wip_limit?: number | null; position?: number };
    }) =>
      unwrap(
        await api.PATCH("/dashboard/columns/{column_id}", {
          params: { path: { column_id: id } },
          body: patch,
        }),
      ),
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: qk.board(boardId) }), invalidate(qc, "today")]),
  });
}

export function useDeleteColumn(boardId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/dashboard/columns/{column_id}", { params: { path: { column_id: id } } }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.board(boardId) }),
  });
}

// ------------------------------ today ------------------------------

export function useToday(today = todayISO()) {
  return useQuery({
    queryKey: qk.today(today),
    queryFn: async () =>
      unwrap(await api.GET("/dashboard/today", { params: { query: { today } } })),
  });
}

// ------------------------------ quick to-dos ------------------------------

const todosKey = ["dashboard", "todos"] as const;

export function useTodos(enabled = true) {
  return useQuery({
    queryKey: todosKey,
    enabled,
    queryFn: async () => unwrap(await api.GET("/dashboard/todos")),
  });
}

export function useAddTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (title: string) =>
      unwrap(await api.POST("/dashboard/todos", { body: { title } })),
    onSuccess: (t) => qc.setQueryData<Todo[]>(todosKey, (old) => [t, ...(old ?? [])]),
  });
}

export function useToggleTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, done }: { id: number; done: boolean }) =>
      unwrap(
        await api.PATCH("/dashboard/todos/{todo_id}", {
          params: { path: { todo_id: id } },
          body: { done },
        }),
      ),
    onMutate: ({ id, done }) =>
      qc.setQueryData<Todo[]>(todosKey, (old) =>
        old?.map((t) => (t.id === id ? { ...t, done } : t)),
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: todosKey }),
  });
}

export function useDeleteTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/dashboard/todos/{todo_id}", { params: { path: { todo_id: id } } })),
    onMutate: (id) => qc.setQueryData<Todo[]>(todosKey, (old) => old?.filter((t) => t.id !== id)),
    onSettled: () => qc.invalidateQueries({ queryKey: todosKey }),
  });
}

export function useClearDoneTodos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await api.DELETE("/dashboard/todos")),
    onSettled: () => qc.invalidateQueries({ queryKey: todosKey }),
  });
}
