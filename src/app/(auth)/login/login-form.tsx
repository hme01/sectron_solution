"use client";

import * as React from "react";
import { ActionForm, Field, SubmitButton } from "@/components/forms";
import { loginAction, verifyMfaAction } from "../actions";

export function LoginForm() {
  const [challenge, setChallenge] = React.useState<string | null>(null);
  if (challenge) {
    return (
      <ActionForm action={verifyMfaAction} redirectTo={(d) => d?.next ?? "/"} className="grid gap-4">
        <input type="hidden" name="challenge" value={challenge} />
        <p className="text-sm text-muted-foreground">Bitte den 6-stelligen Code aus Ihrer Authenticator-App eingeben (oder einen Wiederherstellungscode).</p>
        <Field name="code" label="Bestätigungscode" autoComplete="one-time-code" inputMode="text" required autoFocus />
        <SubmitButton className="mt-2 w-full">Bestätigen</SubmitButton>
        <button type="button" className="text-sm text-primary hover:underline" onClick={() => setChallenge(null)}>Zurück zur Anmeldung</button>
      </ActionForm>
    );
  }
  return (
    <ActionForm
      action={loginAction}
      redirectTo={(d) => (d?.mfaChallenge ? "" : d?.next ?? "/")}
      onSuccess={(d) => { if (d?.mfaChallenge) setChallenge(d.mfaChallenge); }}
      refresh={false}
      className="grid gap-4"
    >
      <Field name="identifier" label="Benutzername oder E-Mail" autoComplete="username" required autoFocus />
      <Field name="password" label="Passwort" type="password" autoComplete="current-password" required />
      <SubmitButton className="mt-2 w-full">Anmelden</SubmitButton>
    </ActionForm>
  );
}
