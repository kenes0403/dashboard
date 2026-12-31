import { CalendarDays, KeyRound, Lock, Trash2, UserPlus, Wallet } from "lucide-react";
import { useState } from "react";

import { firstName, useAddMember, useHousehold, useRemoveMember } from "@/api/household";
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
import { useMe, useSetPin } from "@/lib/auth";

export function FamilyDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const h = useHousehold();
  const add = useAddMember();
  const remove = useRemoveMember();
  const [email, setEmail] = useState("");
  const people = h.data?.people ?? [];
  const owner = h.data?.is_owner ?? false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Family</DialogTitle>
          <DialogDescription>
            Each person signs in with their own Google account and has their own space.
          </DialogDescription>
        </DialogHeader>

        <ul className="grid gap-2 text-sm">
          <li className="flex items-start gap-2.5">
            <Wallet className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <b className="font-medium">Finance is shared</b>: one wallet in dollars and tenge,
              both of you add and edit.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <b className="font-medium">Calendars are visible</b> to each other in Calendar, to
              look at only.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              Everything else (habits, projects, education, applications, interviews) is private to
              each of you.
            </span>
          </li>
        </ul>

        <ul className="grid gap-1 rounded-xl border p-1">
          {people.map((p) => (
            <li key={p.email} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
              <Avatar className="size-8">
                {p.picture_url && <AvatarImage src={p.picture_url} alt="" />}
                <AvatarFallback>{firstName(p).slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {p.name ?? firstName(p)}
                  {p.me && <span className="font-normal text-muted-foreground"> (you)</span>}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {p.email}
                  {p.owner ? " · owner" : p.id === null ? " · hasn't signed in yet" : ""}
                </span>
              </span>
              {owner && !p.owner && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${p.email}`}
                  onClick={() => {
                    if (confirm(`Remove ${p.email}? They lose access; their data is kept.`))
                      remove.mutate(p.email);
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>

        <PinSection />

        {owner && (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) add.mutate(email.trim(), { onSuccess: () => setEmail("") });
            }}
          >
            <div className="flex gap-2">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Their Google email"
                aria-label="Email"
              />
              <Button type="submit" disabled={!email.trim() || add.isPending}>
                <UserPlus /> Add
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Then they open this app on their device and sign in with Google. The device needs to
              be on your Tailscale network too.
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Your own PIN, asked when someone switches to your account on a shared device. */
function PinSection() {
  const me = useMe();
  const save = useSetPin();
  const [pin, setPin] = useState("");
  const [editing, setEditing] = useState(false);
  const has = me.data?.has_pin ?? false;
  return (
    <div className="grid gap-2 rounded-xl border p-3">
      <div className="flex items-center gap-2">
        <KeyRound className="size-4 text-primary" />
        <span className="flex-1 text-sm font-medium">Your PIN {has ? "is on" : "is off"}</span>
        {has && !editing && (
          <Button size="sm" variant="ghost" onClick={() => save.mutate(null)}>
            Remove
          </Button>
        )}
        {!editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {has ? "Change" : "Set PIN"}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        On a shared iPad, switching to your account asks for it, so your private sections stay
        yours.
      </p>
      {editing && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(pin, {
              onSuccess: () => {
                setPin("");
                setEditing(false);
              },
            });
          }}
        >
          <Input
            autoFocus
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="4–8 digits"
            aria-label="New PIN"
          />
          <Button type="submit" disabled={pin.length < 4 || save.isPending}>
            Save
          </Button>
        </form>
      )}
    </div>
  );
}
