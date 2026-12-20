import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Pill used for single-choice pickers and filters. */
export function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

/** Dialog footer: Delete on the left (for existing items), submit on the right. */
export function FormFooter({
  onDelete,
  disabled,
  submit,
}: {
  onDelete?: () => void;
  disabled: boolean;
  submit: string;
}) {
  return (
    <DialogFooter className="gap-2 sm:justify-between">
      {onDelete ? (
        <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
          <Trash2 /> Delete
        </Button>
      ) : (
        <span />
      )}
      <Button type="submit" disabled={disabled}>
        {submit}
      </Button>
    </DialogFooter>
  );
}
