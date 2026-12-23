import { Badge } from "@/components/ui/badge";

export const KIND_TITLES: Record<string, string> = { EMPLOYEES: "Mitarbeiter-Stammdaten", INSURERS: "Krankenkassendaten" };

export function ImportStatusBadge({ status }: { status: string }) {
  if (status === "APPLIED") return <Badge variant="success">Übernommen</Badge>;
  if (status === "DISCARDED") return <Badge variant="secondary">Verworfen</Badge>;
  return <Badge variant="warning">Wartet auf Freigabe</Badge>;
}
