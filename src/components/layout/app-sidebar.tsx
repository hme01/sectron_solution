"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Archive, BarChart3, Building2, Calculator, CalendarDays, DatabaseBackup, LayoutDashboard, ListOrdered,
  LogOut, ScrollText, Settings, UserCog, Users, KeyRound, Menu, X, Sheet, ShieldCheck,
} from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import type { NavItem } from "./nav-items";

const ICONS = { Archive, BarChart3, Building2, Calculator, CalendarDays, DatabaseBackup, LayoutDashboard, ListOrdered, ScrollText, Settings, UserCog, Users, Sheet } as const;

export function AppSidebar({
  items,
  user,
  companyName,
  logoutAction,
}: {
  items: NavItem[];
  user: { displayName: string; roleName: string };
  companyName: string;
  logoutAction: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : href === "/abrechnungen" ? pathname === "/abrechnungen" || (/^\/abrechnungen\/(?!neu|monat)/.test(pathname)) : pathname.startsWith(href);

  const nav = (group: NavItem["group"]) =>
    items
      .filter((i) => i.group === group)
      .map((item) => {
        const Icon = ICONS[item.icon as keyof typeof ICONS] ?? LayoutDashboard;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
              isActive(item.href) ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white",
            )}
          >
            <Icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      });

  return (
    <>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-sidebar px-4 text-sidebar-foreground lg:hidden">
        <span className="font-semibold">Lohnabrechnung</span>
        <button onClick={() => setOpen((v) => !v)} aria-label="Menü" className="cursor-pointer">
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center gap-2.5 px-5">
          <div className="flex size-8 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground">L</div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">Lohnabrechnung</div>
            <div className="truncate text-xs text-sidebar-muted">{companyName}</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {nav("main")}
          {items.some((i) => i.group === "admin") && (
            <div className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">Verwaltung</div>
          )}
          {nav("admin")}
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="px-3 pb-2">
            <div className="truncate text-sm font-medium text-white">{user.displayName}</div>
            <div className="text-xs text-sidebar-muted">{user.roleName}</div>
          </div>
          <Link href="/passwort-aendern" className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent/60">
            <KeyRound className="size-4" /> Passwort ändern
          </Link>
          <Link href="/zwei-faktor" className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent/60">
            <ShieldCheck className="size-4" /> Zwei-Faktor-Anmeldung
          </Link>
          <form action={logoutAction}>
            <button type="submit" className="flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent/60">
              <LogOut className="size-4" /> Abmelden
            </button>
          </form>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
    </>
  );
}
