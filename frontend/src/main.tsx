import "./index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ApiError } from "./api/client";
import { router } from "./router";
import { registerServiceWorker } from "@/lib/push";
import { watchForUpdates } from "@/lib/update";

// Follow the OS light/dark preference (manual toggle comes in Phase 6)
const media = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", media.matches);
applyTheme();
media.addEventListener("change", applyTheme);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // retrying won't fix a 4xx or an upstream error the API already reported (502)
      retry: (failures, error) =>
        !(error instanceof ApiError && (error.status < 500 || error.status === 502)) &&
        failures < 2,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
        <Toaster position="bottom-right" richColors />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);

registerServiceWorker();
watchForUpdates();
