import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type S } from "./client";

export type Household = S["Household"];
export type Person = S["Person"];
export type PartnerCalendar = S["PartnerCalendar"];

const hk = ["household"] as const;

export function useHousehold() {
  return useQuery({
    queryKey: hk,
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await api.GET("/household")),
  });
}

/** Display name: their Google name's first word, else the part of the email before @. */
export const firstName = (p: { name?: string | null; email: string }) =>
  p.name?.split(" ")[0] || p.email.split("@")[0];

/** id → person for everyone who has signed in. */
export function usePeople(): Map<number, Person> {
  const h = useHousehold();
  return new Map((h.data?.people ?? []).flatMap((p) => (p.id === null ? [] : [[p.id, p]])));
}

export function useAddMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (email: string) =>
      unwrap(await api.POST("/household/members", { body: { email } })),
    onSuccess: (h) => qc.setQueryData(hk, h),
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (email: string) => {
      const r = await api.DELETE("/household/members/{email}", { params: { path: { email } } });
      if (r.error) throw new Error("Couldn't remove");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: hk }),
  });
}

/** The other members' events, read-only. */
export function usePartnerEvents(start: string, end: string, enabled: boolean) {
  return useQuery({
    queryKey: ["calendar", "partners", start, end],
    enabled,
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () =>
      unwrap(await api.GET("/calendar/partners", { params: { query: { start, end } } })),
  });
}
