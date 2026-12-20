import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";

import { AppLayout } from "@/components/layout/AppLayout";
import { ApplicationsPage } from "@/pages/ApplicationsPage";
import { CalendarPage } from "@/pages/CalendarPage";
import { EducationPage } from "@/pages/EducationPage";
import { HabitsPage } from "@/pages/HabitsPage";
import { InterviewsPage } from "@/pages/InterviewsPage";
import { PrepPage } from "@/pages/PrepPage";
import { ScriptsPage } from "@/pages/ScriptsPage";
import { BoardPage, ProjectsPage } from "@/pages/TasksPage";
import { TodayPage } from "@/pages/TodayPage";

const rootRoute = createRootRoute({
  component: AppLayout,
  notFoundComponent: () => <p className="text-muted-foreground">Page not found.</p>,
});

const page = <P extends string>(path: P, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

// ?open=<id> opens that interview card (links from Applications)
const interviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/interviews",
  component: InterviewsPage,
  validateSearch: (s: Record<string, unknown>): { open?: number } => ({
    open: Number(s.open) || undefined,
  }),
});

// ?track=support opens the Support / SysAdmin board (links from must-do quotas)
const applicationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/applications",
  component: ApplicationsPage,
  validateSearch: (s: Record<string, unknown>): { track?: "devops" | "support" } => ({
    track: s.track === "support" || s.track === "devops" ? s.track : undefined,
  }),
});

// Metrics and Productivity now live on the Habits page; keep old links working
const moved = (path: string, hash?: string) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: () => {
      throw redirect({ to: "/habits", hash });
    },
  });

const routeTree = rootRoute.addChildren([
  page("/", TodayPage),
  page("/calendar", CalendarPage),
  moved("/metrics"),
  page("/habits", HabitsPage),
  page("/tasks", ProjectsPage),
  page("/tasks/$boardId", BoardPage),
  page("/education", EducationPage),
  moved("/productivity", "focus"),
  applicationsRoute,
  interviewsRoute,
  page("/scripts", ScriptsPage),
  page("/prep", PrepPage),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
