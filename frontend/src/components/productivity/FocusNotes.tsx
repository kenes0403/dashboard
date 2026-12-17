import { BookOpen, ChevronDown } from "lucide-react";
import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { PRODUCTIVITY_NOTES } from "./notes";

const MD =
  "grid gap-2 text-sm leading-relaxed [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_table]:w-full [&_table]:text-left [&_td]:border [&_td]:p-1.5 [&_th]:border [&_th]:p-1.5 [&_ul]:list-disc [&_ul]:pl-5";

function Note({ title, tag, body }: (typeof PRODUCTIVITY_NOTES)[number]) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 p-2.5 text-left text-sm"
      >
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", !open && "-rotate-90")}
        />
        <span className="flex-1 font-medium">{title}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {tag}
        </span>
      </button>
      {open && (
        <div className={cn(MD, "border-t px-3 py-3")}>
          <Markdown remarkPlugins={[remarkGfm]}>{body}</Markdown>
        </div>
      )}
    </li>
  );
}

/** Short notes on planning and focus, filterable by tag. */
export function FocusNotes() {
  const tags = ["All", ...new Set(PRODUCTIVITY_NOTES.map((n) => n.tag))];
  const [tag, setTag] = useState("All");
  const notes = PRODUCTIVITY_NOTES.filter((n) => tag === "All" || n.tag === tag);

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BookOpen className="size-4" /> Focus notes
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap gap-1">
          {tags.map((t) => (
            <Button
              key={t}
              size="sm"
              className="h-7 px-2 text-xs"
              variant={t === tag ? "default" : "outline"}
              onClick={() => setTag(t)}
            >
              {t}
            </Button>
          ))}
        </div>
        <ul className="grid gap-2">
          {notes.map((n) => (
            <Note key={n.title} {...n} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
