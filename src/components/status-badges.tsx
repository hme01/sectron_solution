import { Badge } from "@/components/ui/badge";

export const PAYSLIP_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Entwurf",
  CALCULATED: "Berechnet",
  CHECKED: "Geprüft",
  FINALIZED: "Abgeschlossen",
  CORRECTED: "Korrigiert",
};

export function PayslipStatusBadge({ status }: { status: string }) {
  const variant = status === "FINALIZED" ? "success" : status === "CHECKED" ? "default" : status === "CORRECTED" ? "secondary" : status === "CALCULATED" ? "warning" : "outline";
  return <Badge variant={variant}>{PAYSLIP_STATUS_LABEL[status] ?? status}</Badge>;
}

export const EMPLOYEE_STATUS_LABEL: Record<string, string> = { ACTIVE: "Aktiv", EXITED: "Ausgeschieden", ARCHIVED: "Archiviert" };

export function EmployeeStatusBadge({ status }: { status: string }) {
  const variant = status === "ACTIVE" ? "success" : status === "EXITED" ? "warning" : "secondary";
  return <Badge variant={variant}>{EMPLOYEE_STATUS_LABEL[status] ?? status}</Badge>;
}

export const USER_STATUS_LABEL: Record<string, string> = { ACTIVE: "Aktiv", INVITED: "Eingeladen", DISABLED: "Gesperrt" };

export function UserStatusBadge({ status }: { status: string }) {
  const variant = status === "ACTIVE" ? "success" : status === "INVITED" ? "warning" : "destructive";
  return <Badge variant={variant}>{USER_STATUS_LABEL[status] ?? status}</Badge>;
}
