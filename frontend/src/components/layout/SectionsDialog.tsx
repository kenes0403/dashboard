import { Users } from "lucide-react";

import { useHousehold } from "@/api/household";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useMe, useSetSections } from "@/lib/auth";

import { NAV_GROUPS, SHARED_SECTIONS, sectionKey } from "./nav";

/** Each person picks the sections in their own menu; Today always stays. */
export function SectionsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const me = useMe();
  const household = useHousehold();
  const save = useSetSections();
  const hidden = new Set(me.data?.hidden_sections ?? []);
  const family = (household.data?.people.length ?? 0) > 1;
  const toggle = (key: string, on: boolean) => {
    const next = new Set(hidden);
    if (on) next.delete(key);
    else next.add(key);
    save.mutate([...next]);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Sections</DialogTitle>
          <DialogDescription>
            Choose what's in your menu. Only for you: the others keep theirs. Nothing is deleted,
            turn a section back on any time.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {NAV_GROUPS.map((g) => (
            <div key={g.label} className="grid gap-1">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {g.label}
              </p>
              {g.items
                .filter((i) => i.to !== "/")
                .map(({ to, label, icon: Icon }) => {
                  const key = sectionKey(to);
                  return (
                    <label
                      key={to}
                      className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-sm"
                    >
                      <Icon className="size-4 text-muted-foreground" />
                      <span className="flex-1 font-medium">{label}</span>
                      {family && SHARED_SECTIONS.has(key) && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Users className="size-3" /> shared
                        </span>
                      )}
                      <Switch
                        checked={!hidden.has(key)}
                        disabled={save.isPending}
                        onCheckedChange={(v) => toggle(key, v)}
                        aria-label={label}
                      />
                    </label>
                  );
                })}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
