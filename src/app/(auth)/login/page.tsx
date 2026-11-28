import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/guard";
import { LoginForm } from "./login-form";

export const metadata = { title: "Anmeldung" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ abgelaufen?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const sp = await searchParams;
  return (
    <Card className="overflow-hidden border-0 shadow-2xl">
      <div className="h-1.5 bg-brand-orange" aria-hidden />
      <CardHeader className="items-center pt-7 text-center">
        <CardTitle className="text-xl">Anmeldung Lohnabrechnung</CardTitle>
        <CardDescription>Bitte melden Sie sich mit Ihrem persönlichen Benutzerkonto an.</CardDescription>
      </CardHeader>
      <CardContent className="pb-8">
        {sp.abgelaufen && (
          <Alert variant="info" className="mb-4">
            <AlertDescription className="text-foreground">Ihre Sitzung ist wegen Inaktivität abgelaufen.</AlertDescription>
          </Alert>
        )}
        <LoginForm />
      </CardContent>
    </Card>
  );
}
