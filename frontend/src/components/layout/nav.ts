import {
  BookOpenCheck,
  Briefcase,
  CalendarDays,
  ClipboardList,
  Flame,
  GraduationCap,
  ListTodo,
  ShoppingCart,
  Wallet,
  Sun,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Personal",
    items: [
      { to: "/", label: "Today", icon: Sun },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/habits", label: "Habits", icon: Flame },
      { to: "/tasks", label: "Projects", icon: ListTodo },
      { to: "/education", label: "Education", icon: BookOpenCheck },
      { to: "/finance", label: "Finance", icon: Wallet },
      { to: "/shopping", label: "Shopping", icon: ShoppingCart },
    ],
  },
  {
    label: "Career",
    items: [
      { to: "/applications", label: "Applications", icon: ClipboardList },
      { to: "/interviews", label: "Interviews", icon: Briefcase },
      { to: "/prep", label: "Interview prep", icon: GraduationCap },
    ],
  },
] as const;

/** Nav key of a path, as stored in the person's hidden sections ("/prep" → "prep"). */
export const sectionKey = (to: string) => to.replace(/^\//, "");

/** Sections shared with the family (marked in the menu once there is more than one person). */
export const SHARED_SECTIONS = new Set(["finance", "shopping", "calendar"]);
