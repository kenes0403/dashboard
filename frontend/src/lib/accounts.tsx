import { useState } from "react";

import { PinDialog } from "@/components/layout/AccountSwitcher";
import { type Account, useSwitchAccount } from "@/lib/auth";

export const accountName = (a: { name?: string | null; email: string }) =>
  a.name?.split(" ")[0] || a.email.split("@")[0];

/** Switch to an account; asks its PIN first when it has one. */
export function useAccountSwitch() {
  const sw = useSwitchAccount();
  const [asking, setAsking] = useState<Account | null>(null);
  const start = (a: Account) => (a.has_pin ? setAsking(a) : sw.mutate({ id: a.id }));
  const dialog = asking && <PinDialog account={asking} onClose={() => setAsking(null)} />;
  return { start, dialog, pending: sw.isPending };
}
