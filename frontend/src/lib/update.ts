import { toast } from "sonner";

/**
 * Notice a new deploy and load it. A home-screen app (iPad, phone) can stay open for days
 * on old code that no longer matches the API, so:
 * - coming back to the app reloads it right away, unless you're in the middle of typing
 *   or have a dialog open;
 * - while you're using it, a check every few minutes offers a "Reload" button instead.
 */
const EVERY_MS = 5 * 60_000;

async function latestBuild(): Promise<string | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const v = (await r.json()) as { build?: unknown };
    return typeof v.build === "string" ? v.build : null;
  } catch {
    return null; // offline or the server is restarting: try again later
  }
}

/** Would a reload now throw away something? */
function busy(): boolean {
  const el = document.activeElement;
  const typing =
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable);
  return typing || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

export function watchForUpdates() {
  if (import.meta.env.DEV) return;
  let checking = false;

  const check = async (returning: boolean) => {
    if (checking) return;
    checking = true;
    const build = await latestBuild();
    checking = false;
    if (!build || build === __BUILD_ID__) return;
    if (returning && !busy()) {
      window.location.reload();
      return;
    }
    toast("A new version of LifeOS is ready", {
      id: "app-update",
      duration: Infinity,
      action: { label: "Reload", onClick: () => window.location.reload() },
    });
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check(true);
  });
  window.addEventListener("online", () => void check(false));
  setInterval(() => {
    if (document.visibilityState === "visible") void check(false);
  }, EVERY_MS);
}
