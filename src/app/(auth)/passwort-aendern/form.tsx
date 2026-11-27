"use client";

import { ActionForm, Field, SubmitButton } from "@/components/forms";
import { changePasswordAction } from "../actions";

export function ChangePasswordForm() {
  return (
    <ActionForm action={changePasswordAction} redirectTo="/" className="grid gap-4">
      <Field name="currentPassword" label="Aktuelles Passwort" type="password" autoComplete="current-password" required />
      <Field name="newPassword" label="Neues Passwort" type="password" autoComplete="new-password" required />
      <Field name="confirmPassword" label="Neues Passwort wiederholen" type="password" autoComplete="new-password" required />
      <SubmitButton className="w-full">Passwort speichern</SubmitButton>
    </ActionForm>
  );
}
