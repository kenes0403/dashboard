import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";

import { AppLayout } from "@/components/layout/AppLayout";
import { ApplicationsPage } from "@/pages/ApplicationsPage";
import { CalendarPage } from "@/pages/CalendarPage";
import { HabitsPage } from "@/pages/HabitsPage";
import { InterviewsPage } from "@/pages/InterviewsPage";
import { MetricsPage } from "@/pages/MetricsPage";
import { PrepPage } from "@/pages/PrepPage";
import { ProductivityPage } from "@/pages/ProductivityPage";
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

const routeTree = rootRoute.addChildren([
  page("/", TodayPage),
  page("/calendar", CalendarPage),
  page("/metrics", MetricsPage),
  page("/habits", HabitsPage),
  page("/tasks", ProjectsPage),
  page("/tasks/$boardId", BoardPage),
  page("/productivity", ProductivityPage),
  page("/applications", ApplicationsPage),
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
