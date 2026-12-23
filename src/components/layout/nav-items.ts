import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  permission: Permission;
  group: "main" | "admin";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "LayoutDashboard", permission: "dashboard.view", group: "main" },
  { href: "/mitarbeiter", label: "Mitarbeiter", icon: "Users", permission: "employees.view", group: "main" },
  { href: "/datenimport", label: "Datenimport", icon: "Upload", permission: "data.import", group: "main" },
  { href: "/abrechnungen/monat", label: "Monatsabrechnung", icon: "Sheet", permission: "payroll.view", group: "main" },
  { href: "/abrechnungen/neu", label: "Einzelabrechnung", icon: "Calculator", permission: "payroll.create", group: "main" },
  { href: "/abrechnungen", label: "Abrechnungsarchiv", icon: "Archive", permission: "payroll.view", group: "main" },
  { href: "/urlaub", label: "Urlaub", icon: "CalendarDays", permission: "vacation.view", group: "main" },
  { href: "/auswertungen", label: "Auswertungen", icon: "BarChart3", permission: "reports.view", group: "main" },
  { href: "/lohnarten", label: "Lohnarten", icon: "ListOrdered", permission: "wagetypes.manage", group: "main" },
  { href: "/firma", label: "Firma", icon: "Building2", permission: "company.view", group: "admin" },
  { href: "/admin/benutzer", label: "Benutzer", icon: "UserCog", permission: "users.manage", group: "admin" },
  { href: "/admin/einstellungen", label: "Einstellungen", icon: "Settings", permission: "settings.manage", group: "admin" },
  { href: "/admin/backups", label: "Backups", icon: "DatabaseBackup", permission: "backups.manage", group: "admin" },
  { href: "/admin/audit", label: "Audit-Protokoll", icon: "ScrollText", permission: "audit.view", group: "admin" },
];
