import { Lock } from "lucide-react";
import { useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { accountName } from "@/lib/accounts";
import { type Account, useSwitchAccount } from "@/lib/auth";

export function AccountAvatar({ a, className }: { a: Account; className?: string }) {
  return (
    <Avatar className={className}>
      {a.picture_url && <AvatarImage src={a.picture_url} alt="" />}
      <AvatarFallback>{accountName(a).slice(0, 1).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

export function PinDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const sw = useSwitchAccount();
  const [pin, setPin] = useState("");
  const submit = (value: string) =>
    sw.mutate({ id: account.id, pin: value }, { onError: () => setPin("") });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader className="items-center text-center">
          <AccountAvatar a={account} className="mb-1 size-14" />
          <DialogTitle>{account.name ?? accountName(account)}</DialogTitle>
          <DialogDescription>Enter the PIN to switch to this account.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length >= 4) submit(pin);
          }}
        >
          <Input
            autoFocus
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]*"
            maxLength={8}
            value={pin}
            aria-label="PIN"
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            className="h-12 text-center text-2xl tracking-[0.5em]"
          />
          {sw.error && (
            <p role="alert" className="text-center text-sm text-destructive">
              {sw.error.message}
            </p>
          )}
          <Button type="submit" disabled={pin.length < 4 || sw.isPending}>
            <Lock /> Unlock
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
