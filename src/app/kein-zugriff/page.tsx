import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Kein Zugriff" };

export default function NoAccessPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <ShieldAlert className="size-12 text-destructive" />
      <h1 className="text-2xl font-semibold">Kein Zugriff</h1>
      <p className="max-w-md text-muted-foreground">Für diesen Bereich fehlt Ihnen die Berechtigung. Wenden Sie sich bei Bedarf an Ihren Administrator.</p>
      <Button asChild>
        <Link href="/">Zur Startseite</Link>
      </Button>
    </div>
  );
}
