import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/guard";
import { MfaSetup } from "./mfa-setup";
import { confirmTotpAction, disableTotpAction, regenerateCodesAction, startTotpAction } from "../actions";

export const metadata = { title: "Zwei-Faktor-Anmeldung" };

export default async function MfaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/passwort-aendern");
  return (
    <Card className="shadow-xl">
      <CardHeader>
        <CardTitle>Zwei-Faktor-Anmeldung</CardTitle>
        <CardDescription>
          {user.mfaRequired && !user.totpEnabled
            ? "Für Ihre Rolle ist die Zwei-Faktor-Anmeldung vorgeschrieben. Bitte jetzt einrichten."
            : "Zusätzlicher Schutz Ihres Zugangs durch einen Code aus einer Authenticator-App."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <MfaSetup
          enabled={user.totpEnabled}
          required={user.mfaRequired}
          start={startTotpAction}
          confirm={confirmTotpAction}
          regenerate={regenerateCodesAction}
          disable={disableTotpAction}
        />
        {(user.totpEnabled || !user.mfaRequired) && (
          <p className="text-center text-sm"><Link href="/" className="inline-block py-2 text-primary hover:underline pointer-coarse:py-3">Zurück zur Anwendung</Link></p>
        )}
      </CardContent>
    </Card>
  );
}
