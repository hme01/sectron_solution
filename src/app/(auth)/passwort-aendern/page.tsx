import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/guard";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { ChangePasswordForm } from "./form";

export const metadata = { title: "Passwort ändern" };

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return (
    <Card className="shadow-xl">
      <CardHeader>
        <CardTitle>Passwort ändern</CardTitle>
        <CardDescription>
          {user.mustChangePassword ? "Bitte vergeben Sie vor der ersten Nutzung ein eigenes Passwort. " : ""}
          Mindestens {PASSWORD_MIN_LENGTH} Zeichen, Groß- und Kleinbuchstaben sowie eine Ziffer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChangePasswordForm />
        {!user.mustChangePassword && (
          <p className="mt-4 text-center text-sm">
            <Link href="/" className="inline-block py-2 text-primary hover:underline pointer-coarse:py-3">Zurück zur Anwendung</Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
