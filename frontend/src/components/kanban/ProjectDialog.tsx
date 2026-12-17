import { useState, type FormEvent } from "react";

import type { Project } from "@/api/client";
import { useCreateBoard, useUpdateBoard } from "@/api/dashboard";
import { ColorPicker } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nextColor } from "@/lib/colors";

/** Create a project (no `project`) or rename / recolour one. */
export function ProjectDialog({
  open,
  onOpenChange,
  project,
  count = 0,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  project?: Pick<Project, "id" | "name" | "color">;
  count?: number;
  onCreated?: (id: number) => void;
}) {
  const create = useCreateBoard();
  const update = useUpdateBoard();
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState<string>(project?.color ?? nextColor(count));
  const pending = create.isPending || update.isPending;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const done = { onSuccess: () => onOpenChange(false) };
    if (project) update.mutate({ id: project.id, patch: { name: n, color } }, done);
    else
      create.mutate(
        { name: n, color },
        {
          onSuccess: (b) => {
            onOpenChange(false);
            onCreated?.(b.id);
          },
        },
      );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{project ? "Edit project" : "New project"}</DialogTitle>
            <DialogDescription>
              {project
                ? "Name and colour show on the board, the dock and Today."
                : "Each project gets its own board: Backlog, To do, In progress, Done."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="p-name">Name</Label>
            <Input
              id="p-name"
              autoFocus
              required
              maxLength={100}
              placeholder="LifeOS, Job search, Home…"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>Colour</Label>
            <ColorPicker value={color} onChange={setColor} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !name.trim()}>
              {project ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
