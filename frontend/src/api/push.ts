import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { currentSubscription, subscribeDevice } from "@/lib/push";

import { api, unwrap, type PushPrefs, type ReminderIn } from "./client";

const pk = ["push"] as const;

export function usePushConfig() {
  return useQuery({ queryKey: pk, queryFn: async () => unwrap(await api.GET("/push/config")) });
}

/** Is *this* browser subscribed? (The server only knows the device count.) */
export function useThisDevice() {
  return useQuery({ queryKey: [...pk, "device"], queryFn: currentSubscription });
}

export function useEnablePush() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (publicKey: string) => {
      const sub = await subscribeDevice(publicKey);
      return unwrap(
        await api.POST("/push/subscribe", {
          body: {
            endpoint: sub.endpoint!,
            keys: { p256dh: sub.keys!.p256dh, auth: sub.keys!.auth },
            user_agent: navigator.userAgent.slice(0, 300),
          },
        }),
      );
    },
    onSuccess: () => {
      toast.success("Notifications are on for this device");
      return qc.invalidateQueries({ queryKey: pk });
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useDisablePush() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const sub = await currentSubscription();
      if (!sub) return;
      await api.POST("/push/unsubscribe", { body: { endpoint: sub.endpoint } });
      await sub.unsubscribe();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: pk }),
  });
}

export function useSavePushPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: PushPrefs) => unwrap(await api.PUT("/push/prefs", { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: pk }),
  });
}

export function useTestPush() {
  return useMutation({
    mutationFn: async () => unwrap(await api.POST("/push/test")),
    onSuccess: (r) => toast.success(`Sent to ${r.delivered} device(s)`),
  });
}

// ------------------------------------------------------------------ own reminders

const rk = [...pk, "reminders"] as const;

export function useReminders() {
  return useQuery({
    queryKey: rk,
    queryFn: async () => unwrap(await api.GET("/push/reminders")),
  });
}

export function useSaveReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: number; body: ReminderIn }) =>
      unwrap(
        id
          ? await api.PUT("/push/reminders/{rid}", { params: { path: { rid: id } }, body })
          : await api.POST("/push/reminders", { body }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: rk }),
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap(await api.DELETE("/push/reminders/{rid}", { params: { path: { rid: id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: rk }),
    onError: (e) => toast.error(e.message),
  });
}
