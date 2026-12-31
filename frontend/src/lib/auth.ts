import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, UnauthorizedError, type S } from "@/api/client";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data, response } = await api.GET("/auth/me");
      if (response.status === 401) throw new UnauthorizedError();
      if (!data) throw new Error(`/auth/me failed: ${response.status}`);
      return data;
    },
    retry: (count, err) => !(err instanceof UnauthorizedError) && count < 2,
    staleTime: 5 * 60_000,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.POST("/auth/logout");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.resetQueries({ queryKey: ["me"] });
    },
  });
}

/** Back to the account picker; every account stays remembered on this device. */
export function useLock() {
  return useMutation({
    mutationFn: async () => {
      await api.POST("/auth/lock");
    },
    onSuccess: () => window.location.assign("/"),
  });
}

/** Full-page redirect: Google OAuth must run in the top-level window. */
export const LOGIN_URL = "/api/auth/login";

export type Account = S["Account"];

/** Accounts remembered on this device (works signed out too). */
export function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await api.GET("/auth/accounts");
      return data ?? [];
    },
  });
}

export class PinError extends Error {}

/** Switch to a remembered account, then reload so nothing of the last one stays on screen. */
export function useSwitchAccount() {
  return useMutation({
    mutationFn: async ({ id, pin }: { id: number; pin?: string }) => {
      const { error, response } = await api.POST("/auth/switch", {
        body: { user_id: id, pin: pin ?? null },
      });
      if (!response.ok) {
        const d = (error as { detail?: unknown } | undefined)?.detail;
        throw new PinError(typeof d === "string" ? d : "Couldn't switch");
      }
    },
    onSuccess: () => window.location.assign("/"),
  });
}

export function useSetPin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pin: string | null) => {
      const { response } = await api.PUT("/auth/pin", { body: { pin } });
      if (!response.ok) throw new Error("Couldn't save the PIN");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["me"] });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
    },
  });
}

type Section = S["SectionsIn"]["hidden"][number];

export function useSetSections() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (hidden: string[]) => {
      const { data } = await api.PUT("/auth/sections", {
        body: { hidden: hidden as Section[] },
      });
      return data;
    },
    onSuccess: (me) => me && qc.setQueryData(["me"], me),
  });
}
