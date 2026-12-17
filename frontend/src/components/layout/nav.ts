import {
  Activity,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  ListTodo,
  MessageSquareText,
  Sun,
  Timer,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Personal",
    items: [
      { to: "/", label: "Today", icon: Sun },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/metrics", label: "Metrics", icon: Activity },
      { to: "/habits", label: "Habits", icon: CalendarCheck },
      { to: "/tasks", label: "Projects", icon: ListTodo },
      { to: "/productivity", label: "Productivity", icon: Timer },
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
