"use client";

import * as React from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAction, type ClientActionResult } from "@/components/forms";

/** Eine kurze Rückfrage mit „Abbrechen“ und einer Bestätigung – ohne Pflichtfelder und Zwischenschritte. */
export function ConfirmDialog({ open, onOpenChange, title, text, confirm = "Löschen", destructive = true, pending = false, onConfirm, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text?: React.ReactNode;
  confirm?: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 break-words">{title}</DialogTitle>
          <DialogDescription className={text ? undefined : "sr-only"}>{text ?? title}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Abbrechen</Button></DialogClose>
          <Button variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={pending} autoFocus>
            {pending && <Loader2 className="animate-spin" />} {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Schaltfläche mit Rückfrage. Ohne `children` erscheint das Papierkorb-Symbol, wie es neben jedem
 * Datensatz steht. `loadText` lädt Zusatzangaben erst beim Öffnen (z. B. „2 Dokumente gehören dazu“).
 */
export function ConfirmButton({ children, label, title, text, loadText, confirm, destructive, action, redirectTo, onDone, variant, size, className, disabled }: {
  children?: React.ReactNode;
  /** Bezeichnung des Symbols für Vorleseprogramme */
  label?: string;
  title: string;
  text?: React.ReactNode;
  loadText?: () => Promise<string>;
  confirm?: string;
  destructive?: boolean;
  action: () => Promise<ClientActionResult>;
  redirectTo?: string;
  onDone?: () => void;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <>
      <Button
        type="button"
        variant={variant ?? (children ? "outline" : "ghost")}
        size={size ?? (children ? "sm" : "icon")}
        className={className ?? (children ? undefined : "text-muted-foreground hover:text-destructive")}
        disabled={disabled}
        aria-label={children ? undefined : label ?? title}
        title={children ? undefined : label ?? title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
          setLoaded(null);
          loadText?.().then(setLoaded, () => undefined);
        }}
      >
        {children ?? <Trash2 />}
      </Button>
      <ConfirmDialog
        open={open} onOpenChange={setOpen} title={title} text={loaded ?? text} confirm={confirm} destructive={destructive} pending={pending}
        onConfirm={() => run(action, { redirectTo, onOk: () => { setOpen(false); onDone?.(); } })}
      />
    </>
  );
}
