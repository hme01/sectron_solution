import { Badge } from "@/components/ui/badge";
import { RUN_STATUS, type EmployeeState, type RunStatus } from "@/lib/records/model";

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

/** Aktiv, ausgeschieden, archiviert */
export function StateBadge({ state }: { state: EmployeeState }) {
  return <Badge variant={state === "aktiv" ? "success" : state === "ausgeschieden" ? "warning" : "secondary"}>{state}</Badge>;
}

const RUN_VARIANT = { EINGELESEN: "default", IN_PRUEFUNG: "default", UEBERNOMMEN: "success", TEILWEISE: "warning", VERWORFEN: "secondary", FEHLERHAFT: "destructive" } as const;
export function RunBadge({ status }: { status: RunStatus }) {
  return <Badge variant={RUN_VARIANT[status]}>{RUN_STATUS[status]}</Badge>;
}

export const USER_STATUS_LABEL: Record<string, string> = { ACTIVE: "Aktiv", INVITED: "Eingeladen", DISABLED: "Gesperrt" };

export function UserStatusBadge({ status }: { status: string }) {
  const variant = status === "ACTIVE" ? "success" : status === "INVITED" ? "warning" : "destructive";
  return <Badge variant={variant}>{USER_STATUS_LABEL[status] ?? status}</Badge>;
}
