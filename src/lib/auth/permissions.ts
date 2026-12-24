/**
 * Zentrale Definition aller Berechtigungen und der Standardrollen.
 *
 * Rechte werden AUSSCHLIESSLICH serverseitig geprüft (src/lib/auth/guard.ts).
 * Die Oberfläche blendet Elemente nur zusätzlich aus – sie ist keine Sicherheitsgrenze.
 */
export const PERMISSIONS = {
  "dashboard.view": "Dashboard anzeigen",
  "company.view": "Firmendaten anzeigen",
  "company.edit": "Firmendaten bearbeiten",
  "users.manage": "Benutzer, Rollen und Sitzungen verwalten",
  "employees.view": "Mitarbeiter-Stammdaten (persönlich) anzeigen",
  "employees.create": "Mitarbeiter anlegen",
  "employees.edit": "Persönliche Stammdaten bearbeiten (inkl. Ein-/Austritt)",
  "employees.archive": "Mitarbeiter archivieren/reaktivieren",
  "employees.salary.view": "Vergütung (Lohn/Gehalt) anzeigen",
  "employees.salary.edit": "Vergütung bearbeiten",
  "employees.bank.view": "Bankverbindung anzeigen",
  "employees.bank.edit": "Bankverbindung bearbeiten",
  "employees.tax.view": "Steuerdaten anzeigen",
  "employees.tax.edit": "Steuerdaten bearbeiten",
  "employees.sv.view": "Sozialversicherungsdaten anzeigen",
  "employees.sv.edit": "Sozialversicherungsdaten bearbeiten",
  "payroll.view": "Abrechnungen und Abrechnungsarchiv anzeigen",
  "payroll.create": "Abrechnungen erstellen und berechnen",
  "payroll.check": "Abrechnungen prüfen",
  "payroll.finalize": "Abrechnungen abschließen",
  "payroll.correct": "Korrekturabrechnungen erstellen",
  "payroll.pdf": "PDF-Lohnabrechnungen herunterladen",
  "reports.view": "Auswertungen und Jahreswerte anzeigen",
  "vacation.view": "Urlaub anzeigen",
  "vacation.edit": "Urlaub verwalten",
  "wagetypes.manage": "Lohnarten verwalten",
  "settings.manage": "Einstellungen, Krankenkassen und Jahresparameter verwalten",
  "documents.view": "Dokumente der Personalakten anzeigen",
  "documents.edit": "Dokumente ablegen, zuordnen und löschen",
  "data.export": "Daten exportieren",
  "data.import": "Daten aus Dateien und Dokumenten importieren",
  "records.delete": "Datensätze löschen und aus dem Papierkorb wiederherstellen",
  "records.purge": "Papierkorb endgültig leeren",
  "backups.manage": "Backups verwalten",
  "audit.view": "Audit-Protokoll einsehen",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export function isPermission(p: string): p is Permission {
  return p in PERMISSIONS;
}

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Allgemein", permissions: ["dashboard.view", "company.view", "company.edit"] },
  { label: "Mitarbeiter", permissions: ["employees.view", "employees.create", "employees.edit", "employees.archive"] },
  {
    label: "Besonders geschützte Mitarbeiterdaten",
    permissions: [
      "employees.salary.view", "employees.salary.edit", "employees.bank.view", "employees.bank.edit",
      "employees.tax.view", "employees.tax.edit", "employees.sv.view", "employees.sv.edit",
    ],
  },
  { label: "Lohnabrechnung", permissions: ["payroll.view", "payroll.create", "payroll.check", "payroll.finalize", "payroll.correct", "payroll.pdf", "reports.view", "wagetypes.manage"] },
  { label: "Urlaub", permissions: ["vacation.view", "vacation.edit"] },
  { label: "Dokumente", permissions: ["documents.view", "documents.edit"] },
  { label: "Administration", permissions: ["users.manage", "settings.manage", "data.import", "data.export", "records.delete", "records.purge", "backups.manage", "audit.view"] },
];

export const ROLE_KEYS = ["ADMIN", "PAYROLL", "HR", "READONLY"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const DEFAULT_ROLES: Record<RoleKey, { name: string; description: string; permissions: Permission[] }> = {
  ADMIN: {
    name: "Administrator",
    description: "Vollständiger Zugriff auf alle Funktionen und Daten.",
    permissions: ALL_PERMISSIONS,
  },
  PAYROLL: {
    name: "Lohnbuchhaltung",
    description: "Abrechnungen erstellen, berechnen, prüfen und als PDF ausgeben; abrechnungsrelevante Mitarbeiterdaten pflegen.",
    permissions: [
      "dashboard.view", "company.view",
      "employees.view",
      "employees.salary.view", "employees.salary.edit",
      "employees.bank.view", "employees.bank.edit",
      "employees.tax.view", "employees.tax.edit",
      "employees.sv.view", "employees.sv.edit",
      "payroll.view", "payroll.create", "payroll.check", "payroll.finalize", "payroll.correct", "payroll.pdf",
      "reports.view", "vacation.view", "wagetypes.manage", "documents.view", "documents.edit",
    ],
  },
  HR: {
    name: "Personalverwaltung",
    description: "Mitarbeiter anlegen, persönliche Stammdaten, Ein-/Austritte und Urlaub pflegen. Kein Zugriff auf Gehälter oder Bankdaten.",
    permissions: ["dashboard.view", "company.view", "employees.view", "employees.create", "employees.edit", "employees.archive", "vacation.view", "vacation.edit"],
  },
  READONLY: {
    name: "Lesender Zugriff",
    description: "Nur freigegebene Informationen einsehen, keine Bearbeitung.",
    permissions: ["dashboard.view", "company.view", "employees.view", "vacation.view"],
  },
};

/** Effektive Rechte = Rollenrechte ± individuelle Abweichungen. */
export function effectivePermissions(
  rolePermissions: string[],
  overrides: { permission: string; granted: boolean }[],
): Set<Permission> {
  const set = new Set<Permission>(rolePermissions.filter(isPermission));
  for (const o of overrides) {
    if (!isPermission(o.permission)) continue;
    if (o.granted) set.add(o.permission);
    else set.delete(o.permission);
  }
  return set;
}
