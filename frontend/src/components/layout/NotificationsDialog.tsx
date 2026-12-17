import { BellRing, Share } from "lucide-react";

import type { PushPrefs } from "@/api/client";
import {
  useDisablePush,
  useEnablePush,
  usePushConfig,
  useSavePushPrefs,
  useTestPush,
  useThisDevice,
} from "@/api/push";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { isIOS, isStandalone, pushSupported } from "@/lib/push";

import { RemindersSection } from "./RemindersSection";

const TOGGLES: { key: keyof PushPrefs; label: string; hint: string }[] = [
  { key: "timer", label: "Focus timer", hint: "when a focus block or break ends" },
  { key: "calendar", label: "Calendar", hint: "before events start" },
  { key: "morning", label: "Morning summary", hint: "8:00: tasks due today" },
  { key: "habits", label: "Habits", hint: "20:00 if some habits are still open" },
];

export function NotificationsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const cfg = usePushConfig();
  const device = useThisDevice();
  const enable = useEnablePush();
  const disable = useDisablePush();
  const save = useSavePushPrefs();
  const test = useTestPush();

  const needsInstall = isIOS() && !isStandalone();
  const supported = pushSupported();
  const on = !!device.data;
  const prefs = cfg.data?.prefs;
  const setPref = (patch: Partial<PushPrefs>) => prefs && save.mutate({ ...prefs, ...patch });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Notifications</DialogTitle>
          <DialogDescription>
            Push notifications on this device, even when LifeOS is closed.
          </DialogDescription>
        </DialogHeader>

        {needsInstall ? (
          <div className="grid gap-2 rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-medium">First, install LifeOS on your iPhone:</p>
            <ol className="list-decimal pl-5 text-muted-foreground">
              <li>
                In Safari tap <Share className="inline size-4" /> Share.
              </li>
              <li>Choose “Add to Home Screen”.</li>
              <li>Open LifeOS from the Home Screen and come back here.</li>
            </ol>
          </div>
        ) : !supported ? (
          <p className="text-sm text-muted-foreground">
            This browser doesn't support push notifications.
          </p>
        ) : cfg.isPending || device.isPending ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
              <div className="text-sm">
                <div className="font-medium">
                  {on ? "On for this device" : "Off for this device"}
                </div>
                <div className="text-muted-foreground">
                  {cfg.data?.devices ?? 0} device(s) receive notifications
                </div>
              </div>
              {on ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => test.mutate()}
                    disabled={test.isPending}
                  >
                    Send test
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => disable.mutate()}
                    disabled={disable.isPending}
                  >
                    Turn off
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  onClick={() => cfg.data && enable.mutate(cfg.data.public_key)}
                  disabled={enable.isPending || !cfg.data}
                >
                  <BellRing /> Turn on
                </Button>
              )}
            </div>

            {prefs && (
              <div className="grid gap-3">
                {TOGGLES.map((t) => (
                  <label key={t.key} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium">{t.label}</span>
                      <span className="block text-xs text-muted-foreground">{t.hint}</span>
                    </span>
                    <Switch
                      checked={Boolean(prefs[t.key])}
                      onCheckedChange={(v) => setPref({ [t.key]: v })}
                    />
                  </label>
                ))}
                {prefs.calendar && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Remind before events</span>
                    <Select
                      value={String(prefs.calendar_minutes)}
                      onValueChange={(v) => setPref({ calendar_minutes: Number(v) })}
                    >
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[5, 10, 15, 30, 60].map((m) => (
                          <SelectItem key={m} value={String(m)}>
                            {m} min
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}
            <RemindersSection />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
