import { FileText, Paperclip, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";

import type { HealthFile } from "@/api/client";
import { fileUrl, useDeleteHealthFile } from "@/api/health";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SHOWN = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_MB = 20;

function Tile({ name, src, className }: { name: string; src?: string; className?: string }) {
  return src ? (
    <img src={src} alt={name} className={cn("size-16 rounded-lg border object-cover", className)} />
  ) : (
    <span
      className={cn(
        "flex size-16 flex-col items-center justify-center gap-1 rounded-lg border bg-muted/50 p-1 text-[10px] text-muted-foreground",
        className,
      )}
    >
      <FileText className="size-5 shrink-0" />
      <span className="w-full truncate text-center">{name}</span>
    </span>
  );
}

/** Thumbnails that open the full photo or document in a new tab. */
export function FileStrip({ files, small }: { files: HealthFile[]; small?: boolean }) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <a key={f.id} href={fileUrl(f.id)} target="_blank" rel="noreferrer" title={f.filename}>
          <Tile
            name={f.filename}
            src={SHOWN.has(f.content_type) ? fileUrl(f.id) : undefined}
            className={small ? "size-12" : undefined}
          />
        </a>
      ))}
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground hover:text-destructive"
    >
      <X className="size-3" />
    </button>
  );
}

/** Attached files plus the ones picked now; picked files are uploaded when the form is saved. */
export function FilePicker({
  saved,
  picked,
  onPick,
  accept,
  label,
}: {
  saved: HealthFile[];
  picked: File[];
  onPick: (files: File[]) => void;
  accept?: string;
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const del = useDeleteHealthFile();
  const previews = useMemo(
    () => picked.map((f) => (SHOWN.has(f.type) ? URL.createObjectURL(f) : undefined)),
    [picked],
  );
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  const add = (e: React.ChangeEvent<HTMLInputElement>) => {
    const all = [...(e.target.files ?? [])];
    e.target.value = ""; // the same file can be picked again
    const ok = all.filter((f) => f.size <= MAX_MB * 1024 * 1024);
    if (ok.length < all.length) alert(`Files over ${MAX_MB} MB can't be attached.`);
    onPick([...picked, ...ok]);
  };

  return (
    <div className="grid gap-2">
      {(saved.length > 0 || picked.length > 0) && (
        <div className="flex flex-wrap gap-3">
          {saved.map((f) => (
            <div key={f.id} className="relative">
              <FileStrip files={[f]} />
              <RemoveButton
                label={`Delete ${f.filename}`}
                onClick={() => {
                  if (confirm(`Delete “${f.filename}”?`)) del.mutate(f.id);
                }}
              />
            </div>
          ))}
          {picked.map((f, i) => (
            <div key={i} className="relative">
              <Tile name={f.name} src={previews[i]} className="border-dashed border-primary" />
              <RemoveButton
                label={`Remove ${f.name}`}
                onClick={() => onPick(picked.filter((_, j) => j !== i))}
              />
            </div>
          ))}
        </div>
      )}
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        aria-label={label}
        onChange={add}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={() => input.current?.click()}
      >
        <Paperclip /> {label}
      </Button>
    </div>
  );
}
