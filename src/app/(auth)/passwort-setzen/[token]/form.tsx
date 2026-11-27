"use client";

import { ActionForm, Field, SubmitButton } from "@/components/forms";
import { setPasswordAction } from "../../actions";

export function SetPasswordForm({ token }: { token: string }) {
  return (
    <ActionForm action={setPasswordAction} redirectTo="/login" className="grid gap-4">
      <input type="hidden" name="token" value={token} />
      <Field name="password" label="Neues Passwort" type="password" autoComplete="new-password" required />
      <Field name="confirmPassword" label="Passwort wiederholen" type="password" autoComplete="new-password" required />
      <SubmitButton className="w-full">Passwort speichern</SubmitButton>
    </ActionForm>
  );
}
