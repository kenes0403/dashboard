import { useState, type FormEvent } from "react";

import { Zap } from "lucide-react";

import type { Task } from "@/api/client";
import { useDeleteTask, useUpdateTask } from "@/api/dashboard";
import { usePlanTask } from "@/api/sprints";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { PRIORITIES } from "./priorities";

export function TaskDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const update = useUpdateTask();
  const del = useDeleteTask();
  const plan = usePlanTask();
  const [inSprint, setInSprint] = useState(task.sprint_id !== null);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [priority, setPriority] = useState(task.priority);
  const [due, setDue] = useState(task.due_date ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(
      {
        id: task.id,
        patch: {
          title,
          description: description || null,
          priority,
          due_date: due || null,
        },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Task</DialogTitle>
            <DialogDescription>
              Created {new Date(task.created_at).toLocaleDateString("en-US")}
              {task.completed_at &&
                `, completed ${new Date(task.completed_at).toLocaleDateString("en-US")}`}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="t-title">Name</Label>
            <Input
              id="t-title"
              required
              maxLength={300}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="t-desc">Description</Label>
            <Textarea
              id="t-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Priority</Label>
              <Select value={String(priority)} onValueChange={(v) => setPriority(Number(v))}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p.value} value={String(p.value)}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="t-due">Due</Label>
              <Input id="t-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>

          {!task.completed_at && (
            <label className="flex items-center gap-3 rounded-xl border bg-muted/30 px-3 py-2.5">
              <Zap className="size-4 text-primary" />
              <span className="flex-1 text-sm">
                <span className="block font-medium">In the current sprint</span>
                <span className="text-xs text-muted-foreground">
                  Off: the task waits in the backlog
                </span>
              </span>
              <Switch
                checked={inSprint}
                disabled={plan.isPending}
                onCheckedChange={(v) => {
                  setInSprint(v);
                  plan.mutate(
                    { id: task.id, target: v ? "current" : "backlog" },
                    { onError: () => setInSprint(!v) },
                  );
                }}
              />
            </label>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() =>
                confirm("Delete this task?") && del.mutate(task.id, { onSuccess: onClose })
              }
            >
              Delete
            </Button>
            <Button type="submit" disabled={update.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
