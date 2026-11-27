"use client";

import { ActionForm, Field, SubmitButton } from "@/components/forms";
import { loginAction } from "../actions";

export function LoginForm() {
  return (
    <ActionForm action={loginAction} redirectTo={(d) => d?.next ?? "/"} className="grid gap-4">
      <Field name="identifier" label="Benutzername oder E-Mail" autoComplete="username" required autoFocus />
      <Field name="password" label="Passwort" type="password" autoComplete="current-password" required />
      <SubmitButton className="mt-2 w-full">Anmelden</SubmitButton>
    </ActionForm>
  );
}
