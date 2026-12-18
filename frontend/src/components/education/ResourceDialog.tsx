import { ExternalLink, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import type {
  LearningKind,
  LearningResource,
  LearningResourceIn,
  LearningStatus,
  LearningUnit,
} from "@/api/client";
import { useDeleteResource, useSaveResource } from "@/api/education";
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
import { cn } from "@/lib/utils";

import { ALL_COLUMNS, KINDS, PLATFORMS, UNITS } from "./kinds";

type Form = {
  title: string;
  kind: LearningKind;
  category: string;
  platform: string;
  author: string;
  url: string;
  notes: string;
  status: LearningStatus;
  unit: LearningUnit;
  total: string;
  progress: string;
};

/** Courses count percent; books count pages. */
const DEFAULT_UNIT: Partial<Record<LearningKind, LearningUnit>> = { book: "pages", video: "%" };

export function ResourceDialog({
  resource,
  status = "backlog",
  categories,
  onClose,
}: {
  resource?: LearningResource;
  status?: LearningStatus;
  categories: string[];
  onClose: () => void;
}) {
  const save = useSaveResource();
  const del = useDeleteResource();
  const [form, setForm] = useState<Form>(() => ({
    title: resource?.title ?? "",
    kind: resource?.kind ?? "course",
    category: resource?.category ?? "",
    platform: resource?.platform ?? "",
    author: resource?.author ?? "",
    url: resource?.url ?? "",
    notes: resource?.notes ?? "",
    status: resource?.status ?? status,
    unit: resource?.unit ?? "%",
    total: resource?.total ? String(resource.total) : "",
    progress: resource ? String(resource.progress) : "",
  }));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const setKind = (kind: LearningKind) =>
    setForm((f) => ({
      ...f,
      kind,
      // switch the default unit while the user hasn't typed a total yet
      unit: !resource && !f.total ? (DEFAULT_UNIT[kind] ?? "%") : f.unit,
    }));

  const isPercent = form.unit === "%";
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const total = isPercent ? null : num(form.total);
    const data: LearningResourceIn = {
      title: form.title.trim(),
      kind: form.kind,
      category: form.category.trim() || null,
      platform: form.platform.trim() || null,
      author: form.author.trim() || null,
      url: form.url.trim() || null,
      notes: form.notes.trim() || null,
      status: form.status,
      unit: form.unit,
      total,
    };
    if (!resource) data.progress = num(form.progress) ?? 0;
    save.mutate({ id: resource?.id, data }, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-lg">
        <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <DialogHeader>
            <DialogTitle>{resource ? "Edit resource" : "New learning resource"}</DialogTitle>
            <DialogDescription>
              A course, book, video or anything else you want to learn from.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label>Type</Label>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Type">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  role="radio"
                  aria-checked={form.kind === k.value}
                  onClick={() => setKind(k.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                    form.kind === k.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "hover:bg-muted",
                  )}
                >
                  <k.icon className="size-3.5" /> {k.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="r-title">Title</Label>
            <Input
              id="r-title"
              required
              autoFocus={!resource}
              maxLength={300}
              value={form.title}
              placeholder={
                form.kind === "book"
                  ? "Designing Data-Intensive Applications"
                  : "CKA with practice tests"
              }
              onChange={(e) => set("title", e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="r-cat">Category</Label>
              <Input
                id="r-cat"
                list="edu-categories"
                maxLength={60}
                value={form.category}
                placeholder="Kubernetes"
                onChange={(e) => set("category", e.target.value)}
              />
              <datalist id="edu-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="r-plat">{form.kind === "book" ? "Format / store" : "Platform"}</Label>
              <Input
                id="r-plat"
                list="edu-platforms"
                maxLength={60}
                value={form.platform}
                placeholder={form.kind === "book" ? "Kindle" : "Udemy"}
                onChange={(e) => set("platform", e.target.value)}
              />
              <datalist id="edu-platforms">
                {PLATFORMS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>

          {(form.kind === "book" || form.author) && (
            <div className="grid gap-2">
              <Label htmlFor="r-author">Author</Label>
              <Input
                id="r-author"
                maxLength={200}
                value={form.author}
                onChange={(e) => set("author", e.target.value)}
              />
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="r-url">Link</Label>
            <div className="flex gap-2">
              <Input
                id="r-url"
                type="url"
                maxLength={1000}
                value={form.url}
                placeholder="https://"
                onChange={(e) => set("url", e.target.value)}
              />
              {resource?.url && (
                <Button asChild variant="outline" size="icon" aria-label="Open link">
                  <a href={resource.url} target="_blank" rel="noreferrer">
                    <ExternalLink />
                  </a>
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label>Track by</Label>
              <Select value={form.unit} onValueChange={(v) => set("unit", v as LearningUnit)}>
                <SelectTrigger className="w-full" aria-label="Track by">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="r-total">Total</Label>
              <Input
                id="r-total"
                inputMode="decimal"
                disabled={isPercent}
                value={isPercent ? "100" : form.total}
                placeholder={form.unit === "pages" ? "320" : ""}
                onChange={(e) => set("total", e.target.value)}
              />
            </div>
            {!resource ? (
              <div className="grid gap-2">
                <Label htmlFor="r-prog">{form.unit === "pages" ? "On page" : "Done so far"}</Label>
                <Input
                  id="r-prog"
                  inputMode="decimal"
                  value={form.progress}
                  placeholder="0"
                  onChange={(e) => set("progress", e.target.value)}
                />
              </div>
            ) : (
              <div className="grid gap-2">
                <Label>Column</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => set("status", v as LearningStatus)}
                >
                  <SelectTrigger className="w-full" aria-label="Column">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_COLUMNS.map((c) => (
                      <SelectItem key={c.status} value={c.status}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="r-notes">Notes</Label>
            <Textarea
              id="r-notes"
              rows={3}
              value={form.notes}
              placeholder="Why it's worth it, what to focus on, key takeaways…"
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>

          {resource && (resource.started_on || resource.finished_on) && (
            <p className="text-xs text-muted-foreground">
              {resource.started_on && `Started ${resource.started_on}`}
              {resource.finished_on && ` · finished ${resource.finished_on}`}
            </p>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {resource ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                onClick={() => {
                  if (confirm(`Delete “${resource.title}”?`)) {
                    del.mutate(resource.id, { onSuccess: onClose });
                  }
                }}
              >
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={save.isPending || !form.title.trim()}>
              {resource ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
