import { useState, type FormEvent } from "react";

import type { LearningKind, LearningStatus } from "@/api/client";
import { useBulkAdd } from "@/api/education";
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
import { Textarea } from "@/components/ui/textarea";

import { KINDS, PLATFORMS } from "./kinds";

/** Paste many titles (e.g. your Udemy library), one per line. */
export function BulkAddDialog({
  categories,
  onClose,
}: {
  categories: string[];
  onClose: () => void;
}) {
  const add = useBulkAdd();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<LearningKind>("course");
  const [platform, setPlatform] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState<LearningStatus>("shelf");

  const titles = text
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!titles.length) return;
    add.mutate(
      { titles, kind, platform: platform || null, category: category || null, status },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-lg">
        <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <DialogHeader>
            <DialogTitle>Paste a list</DialogTitle>
            <DialogDescription>
              One title per line. Titles already on your list are skipped.
            </DialogDescription>
          </DialogHeader>

          <Textarea
            autoFocus
            rows={9}
            aria-label="Titles, one per line"
            value={text}
            placeholder={"Docker Mastery\nHelm Kubernetes Packaging\nLinux Administration Bootcamp"}
            onChange={(e) => setText(e.target.value)}
            className="font-mono text-sm"
          />

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as LearningKind)}>
                <SelectTrigger className="w-full" aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => (
                    <SelectItem key={k.value} value={k.value}>
                      {k.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Put into</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as LearningStatus)}>
                <SelectTrigger className="w-full" aria-label="Put into">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="shelf">Library (hidden)</SelectItem>
                  <SelectItem value="backlog">To learn</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="b-plat">Platform</Label>
              <Input
                id="b-plat"
                list="bulk-platforms"
                maxLength={60}
                value={platform}
                placeholder="Udemy"
                onChange={(e) => setPlatform(e.target.value)}
              />
              <datalist id="bulk-platforms">
                {PLATFORMS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="b-cat">Category</Label>
              <Input
                id="b-cat"
                list="bulk-categories"
                maxLength={60}
                value={category}
                placeholder="optional"
                onChange={(e) => setCategory(e.target.value)}
              />
              <datalist id="bulk-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          <DialogFooter>
            <Button type="submit" disabled={!titles.length || add.isPending}>
              Add {titles.length || ""} {titles.length === 1 ? "item" : "items"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
