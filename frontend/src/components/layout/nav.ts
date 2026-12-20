import {
  BookOpenCheck,
  Briefcase,
  CalendarDays,
  ClipboardList,
  Flame,
  GraduationCap,
  HeartPulse,
  ListTodo,
  MessageSquareText,
  Sun,
  Wallet,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Personal",
    items: [
      { to: "/", label: "Today", icon: Sun },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/habits", label: "Habits & metrics", icon: Flame },
      { to: "/tasks", label: "Projects", icon: ListTodo },
      { to: "/education", label: "Education", icon: BookOpenCheck },
      { to: "/health", label: "Sport & health", icon: HeartPulse },
      { to: "/finance", label: "Finance", icon: Wallet },
    ],
  },
  {
    label: "Career",
    items: [
      { to: "/applications", label: "Applications", icon: ClipboardList },
      { to: "/interviews", label: "Interviews", icon: Briefcase },
      { to: "/scripts", label: "Scripts", icon: MessageSquareText },
      { to: "/prep", label: "Interview prep", icon: GraduationCap },
    ],
  },
] as const;
