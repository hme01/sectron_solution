"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm, Field, SubmitButton, type ClientActionResult } from "@/components/forms";

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="grid gap-3">
      <p className="text-sm">
        <strong>Wiederherstellungscodes</strong> – jeweils einmal verwendbar, falls das Smartphone verloren geht. Jetzt sicher notieren
        oder ausdrucken; sie werden nicht erneut angezeigt.
      </p>
      <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm">
        {codes.map((c) => <span key={c}>{c}</span>)}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(codes.join("\n"))}><Copy /> Kopieren</Button>
    </div>
  );
}

export function MfaSetup({
  enabled, required, start, confirm, regenerate, disable,
}: {
  enabled: boolean;
  required: boolean;
  start: () => Promise<ClientActionResult<{ secret: string; qr: string }>>;
  confirm: (fd: FormData) => Promise<ClientActionResult<{ codes: string[] }>>;
  regenerate: (fd: FormData) => Promise<ClientActionResult<{ codes: string[] }>>;
  disable: (fd: FormData) => Promise<ClientActionResult>;
}) {
  const [setup, setSetup] = React.useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const [pending, startTransition] = React.useTransition();

  if (codes) {
    return (
      <div className="grid gap-4">
        <RecoveryCodes codes={codes} />
        <Button asChild><Link href="/">Weiter zur Anwendung</Link></Button>
      </div>
    );
  }

  if (enabled) {
    return (
      <div className="grid gap-6">
        <p className="flex items-center gap-2 text-sm text-success"><ShieldCheck className="size-4" /> Die Zwei-Faktor-Anmeldung ist aktiv.</p>
        <ActionForm action={regenerate} onSuccess={(d) => d && setCodes(d.codes)} refresh={false} className="grid gap-3 border-t pt-4">
          <p className="text-sm font-medium">Neue Wiederherstellungscodes erzeugen</p>
          <Field name="code" label="Aktueller Code aus der App" autoComplete="one-time-code" />
          <SubmitButton variant="outline">Codes neu erzeugen</SubmitButton>
        </ActionForm>
        {!required && (
          <ActionForm action={disable} confirmMessage="Zwei-Faktor-Anmeldung wirklich deaktivieren?" className="grid gap-3 border-t pt-4">
            <p className="text-sm font-medium">Zwei-Faktor-Anmeldung deaktivieren</p>
            <Field name="password" label="Passwort" type="password" autoComplete="current-password" />
            <Field name="code" label="Code aus der App" autoComplete="one-time-code" />
            <SubmitButton variant="destructive">Deaktivieren</SubmitButton>
          </ActionForm>
        )}
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Sie benötigen eine Authenticator-App auf dem Smartphone (z. B. Microsoft Authenticator, Google Authenticator, FreeOTP).
          Bei jeder Anmeldung wird zusätzlich zum Passwort ein 6-stelliger Code abgefragt.
        </p>
        <Button disabled={pending} onClick={() => startTransition(async () => {
          const r = await start();
          if (r.ok && r.data) setSetup(r.data); else if (!r.ok) toast.error(r.error);
        })}>
          {pending && <Loader2 className="animate-spin" />} Einrichtung starten
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm">1. QR-Code mit der Authenticator-App scannen:</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="QR-Code für die Authenticator-App" className="mx-auto size-52 rounded-lg border bg-white p-2" />
      <p className="text-xs text-muted-foreground">Oder Schlüssel manuell eingeben: <span className="break-all font-mono text-foreground">{setup.secret}</span></p>
      <ActionForm action={confirm} onSuccess={(d) => d && setCodes(d.codes)} refresh={false} className="grid gap-3">
        <Field name="code" label="2. Angezeigten 6-stelligen Code eingeben" autoComplete="one-time-code" inputMode="numeric" required />
        <SubmitButton>Aktivieren</SubmitButton>
      </ActionForm>
    </div>
  );
}
