import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { Cert, CertIn, CertPath } from "@/api/client";
import { useDeleteCert, useSaveCert } from "@/api/certs";
import { ColorPicker } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const STATUSES: { value: Cert["status"]; label: string }[] = [
  { value: "planned", label: "Planned" },
  { value: "preparing", label: "Preparing" },
  { value: "passed", label: "Passed" },
];
const NONE = "none";

export function CertDialog({
  cert,
  pathId,
  paths,
  onClose,
}: {
  cert?: Cert;
  pathId: number | null;
  paths: CertPath[];
  onClose: () => void;
}) {
  const save = useSaveCert();
  const del = useDeleteCert();
  const [f, setF] = useState({
    name: cert?.name ?? "",
    code: cert?.code ?? "",
    issuer: cert?.issuer ?? "",
    color: cert?.color ?? "blue",
    image_url: cert?.image_url ?? "",
    status: cert?.status ?? (pathId ? "planned" : "passed"),
    path: String(cert?.path_id ?? pathId ?? NONE),
    target_date: cert?.target_date ?? "",
    passed_on: cert?.passed_on ?? "",
    expires_on: cert?.expires_on ?? "",
    valid_months: cert?.valid_months ? String(cert.valid_months) : "",
    credential_id: cert?.credential_id ?? "",
    credential_url: cert?.credential_url ?? "",
    notes: cert?.notes ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const passed = f.status === "passed";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: CertIn = {
      name: f.name.trim(),
      code: f.code.trim() || null,
      issuer: f.issuer.trim() || null,
      color: f.color,
      image_url: f.image_url.trim() || null,
      status: f.status,
      path_id: f.path === NONE ? null : Number(f.path),
      target_date: f.target_date || null,
      passed_on: passed ? f.passed_on || null : null,
      // left empty: filled from the validity when there is one
      expires_on: passed ? f.expires_on || null : null,
      valid_months: f.valid_months ? Number(f.valid_months) : null,
      credential_id: f.credential_id.trim() || null,
      credential_url: f.credential_url.trim() || null,
      notes: f.notes.trim() || null,
    };
    if (passed && !f.expires_on) delete body.expires_on;
    save.mutate({ id: cert?.id, body }, { onSuccess: onClose });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{cert ? (cert.code ?? cert.name) : "Add certification"}</DialogTitle>
          <DialogDescription>
            A certification you hold or one you're going for. Leave "Expires" empty and it's worked
            out from "Valid for".
          </DialogDescription>
        </DialogHeader>
        <form id="cert-form" onSubmit={submit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_130px]">
            <div className="grid gap-1.5">
              <Label htmlFor="c-name">Name</Label>
              <Input
                id="c-name"
                required
                maxLength={200}
                value={f.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Certified Kubernetes Administrator"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="c-code">Code</Label>
              <Input
                id="c-code"
                maxLength={30}
                value={f.code}
                onChange={(e) => set("code", e.target.value)}
                placeholder="CKA"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="c-issuer">Issuer</Label>
              <Input
                id="c-issuer"
                maxLength={100}
                value={f.issuer}
                onChange={(e) => set("issuer", e.target.value)}
                placeholder="CNCF, AWS, HashiCorp"
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Status</Label>
              <Select value={f.status} onValueChange={(v) => set("status", v as Cert["status"])}>
                <SelectTrigger className="w-full" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Roadmap</Label>
            <Select value={f.path} onValueChange={(v) => set("path", v)}>
              <SelectTrigger className="w-full" aria-label="Roadmap">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>None</SelectItem>
                {paths.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {passed ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor="c-passed">Passed on</Label>
                <Input
                  id="c-passed"
                  type="date"
                  value={f.passed_on}
                  onChange={(e) => set("passed_on", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="c-valid">Valid for, months</Label>
                <Input
                  id="c-valid"
                  type="number"
                  min={1}
                  max={240}
                  value={f.valid_months}
                  onChange={(e) => set("valid_months", e.target.value)}
                  placeholder="24"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="c-expires">Expires</Label>
                <Input
                  id="c-expires"
                  type="date"
                  value={f.expires_on}
                  onChange={(e) => set("expires_on", e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="c-target">Exam date</Label>
                <Input
                  id="c-target"
                  type="date"
                  value={f.target_date}
                  onChange={(e) => set("target_date", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="c-valid2">Valid for, months</Label>
                <Input
                  id="c-valid2"
                  type="number"
                  min={1}
                  max={240}
                  value={f.valid_months}
                  onChange={(e) => set("valid_months", e.target.value)}
                  placeholder="24"
                />
              </div>
            </div>
          )}
          {passed && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="c-cid">Credential ID</Label>
                <Input
                  id="c-cid"
                  maxLength={200}
                  value={f.credential_id}
                  onChange={(e) => set("credential_id", e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="c-curl">Credential link</Label>
                <Input
                  id="c-curl"
                  type="url"
                  value={f.credential_url}
                  onChange={(e) => set("credential_url", e.target.value)}
                  placeholder="https://www.credly.com/badges/…"
                />
              </div>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="c-img">Badge image link</Label>
            <Input
              id="c-img"
              type="url"
              value={f.image_url}
              onChange={(e) => set("image_url", e.target.value)}
              placeholder="Optional: the badge picture, e.g. from Credly"
            />
            <p className="text-xs text-muted-foreground">
              Without a picture the badge is a shield with the code, in this colour:
            </p>
            <ColorPicker value={f.color} onChange={(v) => set("color", v)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="c-notes">Notes</Label>
            <Textarea
              id="c-notes"
              rows={3}
              value={f.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>
        </form>
        <DialogFooter className="gap-2 sm:justify-between">
          {cert ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() => {
                if (confirm(`Delete ${cert.code ?? cert.name}?`))
                  del.mutate(cert.id, { onSuccess: onClose });
              }}
            >
              <Trash2 /> Delete
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" form="cert-form" disabled={!f.name.trim() || save.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
