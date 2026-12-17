import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { useState } from "react";

import type { ApiTokenCreated } from "@/api/client";
import { useCreateToken, useRevokeToken, useTokens } from "@/api/tokens";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const MCP_URL = `${window.location.origin}/api/mcp`;

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="relative rounded-md border bg-muted/50">
      <pre className="overflow-x-auto p-3 pr-10 text-xs leading-relaxed break-all whitespace-pre-wrap">
        {text}
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-1 right-1 size-7"
        onClick={copy}
        aria-label="Copy"
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

function when(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : "never";
}

export function ClaudeConnectorDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const tokens = useTokens(open);
  const create = useCreateToken();
  const revoke = useRevokeToken();
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<ApiTokenCreated | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    create.mutate(name.trim() || "Claude", {
      onSuccess: (t) => {
        setFresh(t);
        setName("");
      },
    });
  };

  const token = fresh?.token ?? "<token>";
  const cli = `claude mcp add --transport http lifeos ${MCP_URL} --header "Authorization: Bearer ${token}"`;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setFresh(null);
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Claude connector</DialogTitle>
          <DialogDescription>
            Let Claude read and update your projects, to-dos and job applications over MCP. Works
            from devices on your tailnet or home network.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="text-sm font-medium">Server URL</div>
          <CopyBlock text={MCP_URL} />
        </div>

        {fresh ? (
          <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <div className="text-sm font-medium">
              Token “{fresh.name}” created. Copy it now: it is not shown again.
            </div>
            <CopyBlock text={fresh.token} />
            <div className="text-sm font-medium">Claude Code</div>
            <CopyBlock text={cli} />
          </div>
        ) : (
          <form onSubmit={submit} className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Token name, e.g. Claude Code laptop"
              maxLength={100}
            />
            <Button type="submit" disabled={create.isPending}>
              <KeyRound /> New token
            </Button>
          </form>
        )}

        <div className="space-y-2">
          <div className="text-sm font-medium">Tokens</div>
          {tokens.isPending ? (
            <Skeleton className="h-10" />
          ) : tokens.data?.length ? (
            <ul className="divide-y rounded-md border">
              {tokens.data.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{t.name}</div>
                    <div className="text-xs text-muted-foreground">
                      …{t.hint} · created {when(t.created_at)} · used {when(t.last_used_at)}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    aria-label={`Revoke ${t.name}`}
                    onClick={() => {
                      if (confirm(`Revoke “${t.name}”? Clients using it stop working.`))
                        revoke.mutate(t.id);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No tokens yet.</p>
          )}
        </div>

        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">Claude Desktop setup</summary>
          <p className="mt-2">
            Settings → Developer → Edit config, then add (needs Node.js for <code>npx</code>):
          </p>
          <div className="mt-2">
            <CopyBlock
              text={JSON.stringify(
                {
                  mcpServers: {
                    lifeos: {
                      command: "npx",
                      args: [
                        "-y",
                        "mcp-remote",
                        MCP_URL,
                        "--header",
                        `Authorization: Bearer ${token}`,
                      ],
                    },
                  },
                },
                null,
                2,
              )}
            />
          </div>
        </details>
      </DialogContent>
    </Dialog>
  );
}
