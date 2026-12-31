import { ChevronRight, Lock, UserPlus } from "lucide-react";

import { AccountAvatar } from "@/components/layout/AccountSwitcher";
import { accountName, useAccountSwitch } from "@/lib/accounts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LOGIN_URL, useAccounts } from "@/lib/auth";

export function LoginPage() {
  const accounts = useAccounts();
  const sw = useAccountSwitch();
  const list = accounts.data ?? [];
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">LifeOS</CardTitle>
          <CardDescription>
            {list.length ? "Who's using LifeOS?" : "Personal workspace for the family."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {list.length > 0 && (
            <ul className="grid gap-2">
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    disabled={sw.pending}
                    onClick={() => sw.start(a)}
                    className="flex w-full items-center gap-3 rounded-xl border p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                  >
                    <AccountAvatar a={a} className="size-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{a.name ?? accountName(a)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.email}
                      </span>
                    </span>
                    {a.has_pin && (
                      <Lock className="size-4 text-muted-foreground" aria-label="PIN" />
                    )}
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button asChild className="w-full" variant={list.length ? "outline" : "default"}>
            <a href={LOGIN_URL}>
              {list.length ? (
                <>
                  <UserPlus /> Another account
                </>
              ) : (
                "Sign in with Google"
              )}
            </a>
          </Button>
        </CardContent>
      </Card>
      {sw.dialog}
    </div>
  );
}
