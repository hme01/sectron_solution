"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ClientActionResult } from "@/components/forms";

/**
 * Sicherheitsabfrage vor dem endgültigen Löschen: zählt auf, was gelöscht wird, und
 * verlangt einen Haken. `blocked` zeigt statt der Schaltfläche den Grund an.
 */
export function DeleteDialog({ trigger, title, description, children, blocked, action, redirectTo }: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  children: React.ReactNode;
  blocked?: React.ReactNode;
  action: () => Promise<ClientActionResult>;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [agreed, setAgreed] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function run() {
    startTransition(async () => {
      const res = await action();
      if (res.ok) {
        setOpen(false);
        if (res.message) toast.success(res.message);
        if (redirectTo) router.push(redirectTo);
        else router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); setAgreed(false); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm">
          {children}
          {blocked ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3">{blocked}</div>
          ) : (
            <label className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--primary)] md:size-4" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>Ich möchte diese Daten unwiderruflich löschen. Bereits erstellte Backups enthalten sie weiterhin.</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Abbrechen</Button></DialogClose>
          {!blocked && (
            <Button variant="destructive" onClick={run} disabled={!agreed || pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Endgültig löschen
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
