"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Archive, BarChart3, Building2, Calculator, CalendarDays, DatabaseBackup, LayoutDashboard, ListOrdered,
  LogOut, ScrollText, Settings, UserCog, Users, KeyRound, Menu, X, Sheet, ShieldCheck, Upload, Download, FolderOpen, HeartPulse, Trash2, Palette,
} from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, type NavItem } from "./nav-items";
import { SearchBox } from "./search-box";

const ICONS = { Archive, BarChart3, Building2, Calculator, CalendarDays, DatabaseBackup, LayoutDashboard, ListOrdered, ScrollText, Settings, UserCog, Users, Sheet, Upload, Download, FolderOpen, HeartPulse, Trash2, Palette } as const;

/**
 * Navigation: ab 1024 px feste Seitenleiste, darunter Kopfleiste mit ausklappbarem Menü.
 * Berücksichtigt Safe Areas (iPhone-Notch, Android-Gestenleiste) und große Touch-Ziele.
 */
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
  // Das Menü gilt nur für die Seite, auf der es geöffnet wurde → schließt sich bei Seitenwechsel automatisch
  const [openedOn, setOpenedOn] = React.useState<string | null>(null);
  const open = openedOn === pathname;
  const setOpen = React.useCallback((value: boolean) => setOpenedOn(value ? pathname : null), [pathname]);

  // Escape-Taste, Hintergrund nicht scrollen lassen
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, setOpen]);

  const isActive = (href: string) =>
    href === "/" || href === "/firma" ? pathname === href : href === "/abrechnungen" ? pathname === "/abrechnungen" || /^\/abrechnungen\/(?!neu|monat)/.test(pathname) : pathname.startsWith(href);

  const link = (href: string, label: string, Icon: React.ComponentType<{ className?: string }>, active = false) => (
    <Link
      key={href}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors pointer-coarse:min-h-12 pointer-coarse:text-base",
        "outline-none focus-visible:ring-2 focus-visible:ring-brand-orange",
        active
          ? "bg-sidebar-accent font-medium text-white before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-brand-orange"
          : "text-sidebar-foreground/85 hover:bg-sidebar-accent/70 hover:text-white",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );

  const nav = (group: NavItem["group"]) =>
    items.filter((i) => i.group === group).map((item) => link(item.href, item.label, ICONS[item.icon as keyof typeof ICONS] ?? LayoutDashboard, isActive(item.href)));

  return (
    <>
      {/* Kopfleiste für Smartphone und Tablet */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-sidebar px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] text-sidebar-foreground shadow-sm lg:hidden">
        <Link href="/" className="flex min-h-11 shrink-0 items-center max-[420px]:w-11 max-[420px]:overflow-hidden" aria-label="Zur Startseite">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sectron-logo-white.svg" alt="Sectron Solutions GmbH" className="h-8 w-auto shrink-0 max-[420px]:[clip-path:inset(0_calc(100%-36px)_0_0)]" />
        </Link>
        <SearchBox className="ml-auto min-w-0 flex-1 sm:max-w-sm" />
        <button
          onClick={() => setOpen(!open)}
          aria-label={open ? "Menü schließen" : "Menü öffnen"}
          aria-expanded={open}
          aria-controls="app-navigation"
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange"
        >
          {open ? <X className="size-6" /> : <Menu className="size-6" />}
        </button>
      </header>
      <div className="h-1 bg-brand-orange lg:hidden" aria-hidden />

      <aside
        id="app-navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[min(18rem,85vw)] flex-col overflow-y-auto overscroll-contain bg-sidebar text-sidebar-foreground transition-transform duration-200 lg:w-64 lg:translate-x-0 3xl:w-72",
          "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
          open ? "translate-x-0 shadow-2xl" : "-translate-x-full",
        )}
      >
        <div className="border-b border-white/10 px-5 pb-4 pt-5">
          <Link href="/" className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-orange" aria-label="Zur Startseite">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/sectron-logo-white.svg" alt="Sectron Solutions GmbH" className="h-10 w-auto" />
          </Link>
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="rounded bg-brand-orange px-1.5 py-0.5 font-semibold uppercase tracking-wide text-brand-navy">Lohn</span>
            <span className="truncate text-sidebar-muted" title={companyName}>{companyName}</span>
          </div>
        </div>
        <nav className="space-y-1 px-3 py-3" aria-label="Hauptnavigation">
          {NAV_GROUPS.filter(([g]) => items.some((i) => i.group === g)).map(([g, title]) => (
            <React.Fragment key={g}>
              {title && <div className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">{title}</div>}
              {nav(g)}
            </React.Fragment>
          ))}
        </nav>
        <div className="mt-auto border-t border-white/10 p-3">
          <div className="px-3 pb-2">
            <div className="truncate text-sm font-medium text-white">{user.displayName}</div>
            <div className="text-xs text-sidebar-muted">{user.roleName}</div>
          </div>
          {link("/passwort-aendern", "Passwort ändern", KeyRound)}
          {link("/zwei-faktor", "Zwei-Faktor-Anmeldung", ShieldCheck)}
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 outline-none hover:bg-sidebar-accent/70 focus-visible:ring-2 focus-visible:ring-brand-orange pointer-coarse:min-h-12 pointer-coarse:text-base"
            >
              <LogOut className="size-4" /> Abmelden
            </button>
          </form>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-brand-navy/50 backdrop-blur-[1px] lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
    </>
  );
}
