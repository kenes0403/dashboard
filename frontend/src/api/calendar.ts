import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { seriesVar } from "@/lib/colors";

import {
  api,
  unwrap,
  type AvailabilityPrefs,
  type GEvent,
  type GEventIn,
  type GEventPatch,
  type RoutineIn,
} from "./client";

const ck = {
  cals: ["calendar", "cals"] as const,
  events: ["calendar", "events"] as const,
  range: (start: string, end: string) => ["calendar", "events", start, end] as const,
  sync: ["calendar", "sync"] as const,
};

export const LIFEOS_CAL = "lifeos";

/** Full-page redirect: Google consent must run in the top-level window. */
export const CALENDAR_CONNECT_URL = "/api/google/connect";

/** Event/calendar colours are a palette token (LifeOS) or a #hex (Google). */
export const calColor = (c: string) => (c.startsWith("#") ? c : seriesVar(c));

export function useGoogleStatus() {
  return useQuery({
    queryKey: ["google", "status"],
    queryFn: async () => unwrap(await api.GET("/google/status")),
  });
}

export function useCalendars() {
  return useQuery({
    queryKey: ck.cals,
    queryFn: async () => unwrap(await api.GET("/calendar/calendars")),
  });
}

/** Events between two instants (ISO strings). Polls faster while edits await Google. */
export function useEvents(start: string, end: string) {
  return useQuery({
    queryKey: ck.range(start, end),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.some((e) => e.sync === "pending") ? 3_000 : 60_000),
    queryFn: async () =>
      unwrap(await api.GET("/calendar/events", { params: { query: { start, end } } })),
  });
}

export function useSyncStatus() {
  return useQuery({
    queryKey: ck.sync,
    refetchInterval: 60_000,
    queryFn: async () => unwrap(await api.GET("/calendar/sync")),
  });
}

export function useSyncNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (maxAge: number = 0) =>
      unwrap(await api.POST("/calendar/sync", { params: { query: { max_age: maxAge } } })),
    onSuccess: (status) => {
      qc.setQueryData(ck.sync, status);
      return qc.invalidateQueries({ queryKey: ["calendar"] });
    },
  });
}

export function useSelectCalendars() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) =>
      unwrap(await api.PUT("/calendar/selection", { body: { ids } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["calendar"] }),
  });
}

type Snapshot = [readonly unknown[], GEvent[] | undefined][];

/** Apply a change to every cached events range; returns the previous state for rollback. */
async function patchCached(qc: QueryClient, fn: (list: GEvent[]) => GEvent[]): Promise<Snapshot> {
  await qc.cancelQueries({ queryKey: ck.events });
  const prev = qc.getQueriesData<GEvent[]>({ queryKey: ck.events });
  for (const [key, list] of prev) if (list) qc.setQueryData(key, fn(list));
  return prev;
}

const restore = (qc: QueryClient, snap?: Snapshot) => {
  for (const [key, list] of snap ?? []) qc.setQueryData(key, list);
};

const settle = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: ck.events }),
    qc.invalidateQueries({ queryKey: ck.sync }),
    qc.invalidateQueries({ queryKey: ["calendar", "availability"] }),
  ]);

export function useCreateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: GEventIn) => unwrap(await api.POST("/calendar/events", { body })),
    onSuccess: () => {
      toast.success("Event added");
      return settle(qc);
    },
  });
}

export type EventChange = { id: number; patch: GEventPatch; optimistic?: Partial<GEvent> };

/** Edit an event; `optimistic` fields show immediately (drag to move / resize). */
export function useUpdateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: EventChange) =>
      unwrap(
        await api.PATCH("/calendar/events/{event_id}", {
          params: { path: { event_id: id } },
          body: patch,
        }),
      ),
    onMutate: async ({ id, optimistic }) =>
      optimistic
        ? patchCached(qc, (list) =>
            list.map((e) => (e.id === id ? { ...e, ...optimistic, sync: e.sync } : e)),
          )
        : undefined,
    onError: (_e, _v, snap) => restore(qc, snap),
    onSettled: () => settle(qc),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(
        await api.DELETE("/calendar/events/{event_id}", { params: { path: { event_id: id } } }),
      ),
    onMutate: (id) => patchCached(qc, (list) => list.filter((e) => e.id !== id)),
    onError: (_e, _v, snap) => restore(qc, snap),
    onSettled: () => settle(qc),
  });
}

// ------------------------------------------------------------------ availability & routines

const ak = {
  prefs: ["calendar", "prefs"] as const,
  routines: ["calendar", "routines"] as const,
  free: ["calendar", "availability"] as const,
};

/** The device's IANA time zone, e.g. "America/Chicago". */
export const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useAvailabilityPrefs() {
  return useQuery({
    queryKey: ak.prefs,
    queryFn: async () => unwrap(await api.GET("/calendar/availability/prefs")),
  });
}

export function useSaveAvailabilityPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: AvailabilityPrefs) =>
      unwrap(await api.PUT("/calendar/availability/prefs", { body })),
    onSuccess: (p) => {
      qc.setQueryData(ak.prefs, p);
      return qc.invalidateQueries({ queryKey: ak.free });
    },
    onError: (e) => toast.error(e.message),
  });
}

/** Free time between two dates (YYYY-MM-DD, inclusive), with ready-to-paste text. */
export function useAvailability(start: string, end: string, enabled: boolean) {
  return useQuery({
    queryKey: [...ak.free, start, end],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET("/calendar/availability", {
          params: { query: { start, end, tz: deviceTz() } },
        }),
      ),
  });
}

export function useRoutines() {
  return useQuery({
    queryKey: ak.routines,
    queryFn: async () => unwrap(await api.GET("/calendar/routines")),
  });
}

export function useSaveRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: number; body: RoutineIn }) =>
      unwrap(
        id
          ? await api.PUT("/calendar/routines/{rid}", { params: { path: { rid: id } }, body })
          : await api.POST("/calendar/routines", { body }),
      ),
    onSuccess: (_r, v) => {
      toast.success(v.id ? "Routine saved" : "Routine added");
      return Promise.all([
        qc.invalidateQueries({ queryKey: ak.routines }),
        qc.invalidateQueries({ queryKey: ak.free }),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/calendar/routines/{rid}", { params: { path: { rid: id } } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ak.routines }),
        qc.invalidateQueries({ queryKey: ak.free }),
      ]),
    onError: (e) => toast.error(e.message),
  });
}
