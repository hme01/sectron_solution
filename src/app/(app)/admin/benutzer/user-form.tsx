"use client";

import * as React from "react";
import { ActionForm, Field, SelectField, SubmitButton, type ClientActionResult } from "@/components/forms";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Copy, Link2 } from "lucide-react";

export function LinkDisplay({ link, expiresAt }: { link: string; expiresAt?: string }) {
  return (
    <Alert variant="success">
      <Link2 />
      <div className="grid w-full gap-2">
        <AlertTitle>Persönlicher Link zum Festlegen des Passworts</AlertTitle>
        <AlertDescription>
          Bitte sicher an den Benutzer übermitteln (nicht per unverschlüsselter Massen-E-Mail). Der Link ist nur einmal verwendbar
          {expiresAt ? ` und gültig bis ${new Date(expiresAt).toLocaleString("de-DE")}` : ""}.
        </AlertDescription>
        <div className="flex gap-2">
          <code className="flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{link}</code>
          <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(link)}>
            <Copy /> Kopieren
          </Button>
        </div>
      </div>
    </Alert>
  );
}

export function NewUserForm({ roles, action }: { roles: { value: string; label: string }[]; action: (fd: FormData) => Promise<ClientActionResult<{ id: string; link?: string }>> }) {
  const [mode, setMode] = React.useState<"invite" | "password">("invite");
  const [link, setLink] = React.useState<string | null>(null);
  if (link) return <LinkDisplay link={link} />;
  return (
    <ActionForm
      action={action}
      onSuccess={(d) => (d?.link ? setLink(d.link) : undefined)}
      redirectTo={mode === "password" ? "/admin/benutzer" : undefined}
      refresh={false}
      className="grid gap-4 sm:grid-cols-2"
    >
      <Field name="username" label="Benutzername" required hint="Kleinbuchstaben, z. B. m.mueller" autoComplete="off" />
      <Field name="displayName" label="Name" required />
      <Field name="email" label="E-Mail-Adresse" type="email" required />
      <SelectField name="roleId" label="Rolle" options={roles} required placeholder="Bitte wählen" />
      <div className="sm:col-span-2 grid gap-2">
        <span className="text-sm font-medium">Zugang</span>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="mode" value="invite" checked={mode === "invite"} onChange={() => setMode("invite")} /> Einladungslink erzeugen (Benutzer legt Passwort selbst fest)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="mode" value="password" checked={mode === "password"} onChange={() => setMode("password")} /> Startpasswort vergeben (muss bei erster Anmeldung geändert werden)
        </label>
      </div>
      {mode === "password" && <Field name="password" label="Startpasswort" type="password" autoComplete="new-password" required className="sm:col-span-2" />}
      <div className="sm:col-span-2">
        <SubmitButton>Benutzer anlegen</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function ResetLinkButton({ action }: { action: () => Promise<ClientActionResult<{ link: string; expiresAt: string }>> }) {
  const [res, setRes] = React.useState<{ link: string; expiresAt: string } | null>(null);
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  return (
    <div className="grid gap-3">
      <div>
        <Button type="button" variant="outline" className="h-auto min-h-9 whitespace-normal text-left" disabled={pending} onClick={() => start(async () => {
          const r = await action();
          if (r.ok && r.data) { setRes(r.data); setError(null); } else if (!r.ok) setError(r.error);
        })}>
          <Link2 /> Link zum Zurücksetzen erzeugen
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {res && <LinkDisplay link={res.link} expiresAt={res.expiresAt} />}
    </div>
  );
}
