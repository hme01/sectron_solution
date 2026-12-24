import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  permission: Permission;
  group: "main" | "data" | "admin";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Übersicht", icon: "LayoutDashboard", permission: "dashboard.view", group: "main" },
  { href: "/mitarbeiter", label: "Mitarbeiter", icon: "Users", permission: "employees.view", group: "main" },
  { href: "/abrechnungen/monat", label: "Monatsabrechnung", icon: "Sheet", permission: "payroll.view", group: "main" },
  { href: "/abrechnungen/neu", label: "Einzelabrechnung", icon: "Calculator", permission: "payroll.create", group: "main" },
  { href: "/abrechnungen", label: "Abrechnungsarchiv", icon: "Archive", permission: "payroll.view", group: "main" },
  { href: "/urlaub", label: "Urlaub", icon: "CalendarDays", permission: "vacation.view", group: "main" },
  { href: "/dokumente", label: "Dokumente", icon: "FolderOpen", permission: "documents.view", group: "main" },
  { href: "/auswertungen", label: "Auswertungen", icon: "BarChart3", permission: "reports.view", group: "main" },
  { href: "/datenimport", label: "Datenimport", icon: "Upload", permission: "data.import", group: "data" },
  { href: "/datenexport", label: "Datenexport", icon: "Download", permission: "data.export", group: "data" },
  { href: "/admin/backups", label: "Datensicherung", icon: "DatabaseBackup", permission: "backups.manage", group: "data" },
  { href: "/papierkorb", label: "Papierkorb", icon: "Trash2", permission: "records.delete", group: "data" },
  { href: "/firma", label: "Firma", icon: "Building2", permission: "company.view", group: "admin" },
  { href: "/firma/vorlage", label: "PDF-Vorlage", icon: "Palette", permission: "settings.manage", group: "admin" },
  { href: "/krankenkassen", label: "Krankenkassen", icon: "HeartPulse", permission: "settings.manage", group: "admin" },
  { href: "/lohnarten", label: "Lohnarten", icon: "ListOrdered", permission: "wagetypes.manage", group: "admin" },
  { href: "/admin/benutzer", label: "Benutzer", icon: "UserCog", permission: "users.manage", group: "admin" },
  { href: "/admin/einstellungen", label: "Einstellungen", icon: "Settings", permission: "settings.manage", group: "admin" },
  { href: "/admin/audit", label: "Audit-Protokoll", icon: "ScrollText", permission: "audit.view", group: "admin" },
];
export const NAV_GROUPS: [NavItem["group"], string][] = [["main", ""], ["data", "Daten"], ["admin", "Verwaltung"]];
