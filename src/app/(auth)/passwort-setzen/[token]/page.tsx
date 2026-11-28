import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { findValidToken } from "@/server/services/auth";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { SetPasswordForm } from "./form";

export const metadata = { title: "Passwort festlegen" };

export default async function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await findValidToken(token);
  return (
    <Card className="shadow-xl">
      <CardHeader>
        <CardTitle>Passwort festlegen</CardTitle>
        <CardDescription>
          {row ? `Benutzerkonto: ${row.user.username}. ` : ""}Mindestens {PASSWORD_MIN_LENGTH} Zeichen, Groß- und Kleinbuchstaben sowie eine Ziffer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {row ? (
          <SetPasswordForm token={token} />
        ) : (
          <p className="text-sm text-destructive">Der Link ist ungültig oder abgelaufen. Bitte wenden Sie sich an Ihren Administrator.</p>
        )}
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="inline-block py-2 text-primary hover:underline pointer-coarse:py-3">Zur Anmeldung</Link>
        </p>
      </CardContent>
    </Card>
  );
}
