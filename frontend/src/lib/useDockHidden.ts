import { useState } from "react";

const HIDDEN_KEY = "lifeos.dock.hidden";

/** Whether the projects dock is hidden; remembered per browser. */
export function useDockHidden() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) === "1");
  const set = (v: boolean) => {
    localStorage.setItem(HIDDEN_KEY, v ? "1" : "0");
    setHidden(v);
  };
  return [hidden, set] as const;
}
