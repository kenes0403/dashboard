import {
  BookOpen,
  FileText,
  FlaskConical,
  GraduationCap,
  Library,
  PlayCircle,
  Shapes,
  type LucideIcon,
} from "lucide-react";

import type { LearningKind, LearningResource, LearningStatus, LearningUnit } from "@/api/client";

export const KINDS: { value: LearningKind; label: string; icon: LucideIcon; color: string }[] = [
  { value: "course", label: "Course", icon: GraduationCap, color: "violet" },
  { value: "book", label: "Book", icon: BookOpen, color: "orange" },
  { value: "video", label: "Video", icon: PlayCircle, color: "red" },
  { value: "article", label: "Article", icon: FileText, color: "blue" },
  { value: "docs", label: "Docs", icon: Library, color: "aqua" },
  { value: "lab", label: "Lab", icon: FlaskConical, color: "green" },
  { value: "other", label: "Other", icon: Shapes, color: "magenta" },
];
export const kindOf = (k: LearningKind) => KINDS.find((x) => x.value === k) ?? KINDS[6];

export const COLUMNS: { status: LearningStatus; label: string; empty: string }[] = [
  { status: "backlog", label: "To learn", empty: "Saved resources wait here" },
  { status: "in_progress", label: "In progress", empty: "Drag something here to start" },
  { status: "done", label: "Done", empty: "Finished courses and books land here" },
];

/** The library sits outside the board; a card can be moved there and back. */
export const LIBRARY = { status: "shelf" as LearningStatus, label: "Library" };
export const ALL_COLUMNS = [LIBRARY, ...COLUMNS];

export const UNITS: { value: LearningUnit; label: string }[] = [
  { value: "%", label: "Percent" },
  { value: "pages", label: "Pages" },
  { value: "lessons", label: "Lessons" },
  { value: "chapters", label: "Chapters" },
  { value: "videos", label: "Videos" },
  { value: "hours", label: "Hours" },
];

export const PLATFORMS = [
  "Udemy",
  "KodeKloud",
  "Coursera",
  "YouTube",
  "O'Reilly",
  "Pluralsight",
  "A Cloud Guru",
  "Linux Foundation",
  "freeCodeCamp",
  "Kindle",
];

const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** "42%", "p. 120 / 320", "7 / 24 lessons" */
export function progressLabel(r: LearningResource): string {
  if (r.unit === "%") return `${num(r.progress)}%`;
  if (r.unit === "pages")
    return r.total ? `p. ${num(r.progress)} / ${num(r.total)}` : `p. ${num(r.progress)}`;
  return r.total
    ? `${num(r.progress)} / ${num(r.total)} ${r.unit}`
    : `${num(r.progress)} ${r.unit}`;
}
