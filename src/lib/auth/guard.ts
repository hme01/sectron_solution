import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE, validateSessionToken } from "./session";
import { effectivePermissions, type Permission } from "./permissions";
import { getSecuritySettings } from "@/server/settings";

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  roleKey: string;
  roleName: string;
  permissions: Set<Permission>;
  mustChangePassword: boolean;
  sessionId: string;
  totpEnabled: boolean;
  /** Zwei-Faktor-Anmeldung ist für die Rolle Pflicht */
  mfaRequired: boolean;
}

export class ForbiddenError extends Error {
  constructor(message = "Keine Berechtigung für diese Aktion.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class UnauthenticatedError extends Error {
  constructor() {
    super("Nicht angemeldet oder Sitzung abgelaufen.");
    this.name = "UnauthenticatedError";
  }
}

/** Lädt Benutzer inkl. effektiver Rechte für eine gültige Sitzung. */
export async function loadUserForSession(sessionId: string, userId: string): Promise<CurrentUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: { include: { permissions: true } }, permissionOverrides: true },
  });
  if (!user || user.status !== "ACTIVE") return null;
  const settings = await getSecuritySettings();
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    roleKey: user.role.key,
    roleName: user.role.name,
    permissions: effectivePermissions(user.role.permissions.map((p) => p.permission), user.permissionOverrides),
    mustChangePassword: user.mustChangePassword,
    sessionId,
    totpEnabled: user.totpEnabled,
    mfaRequired: settings.mfaRequiredRoles.includes(user.role.key),
  };
}

/** Aktueller Benutzer der Anfrage (pro Request gecacht). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await validateSessionToken(token);
  if (!session) return null;
  return loadUserForSession(session.id, session.userId);
});

export function can(user: CurrentUser | null, ...perms: Permission[]): boolean {
  return !!user && perms.every((p) => user.permissions.has(p));
}

export function canAny(user: CurrentUser | null, ...perms: Permission[]): boolean {
  return !!user && perms.some((p) => user.permissions.has(p));
}

/** Für Seiten: leitet zur Anmeldung bzw. zur Hinweisseite um. */
export async function requirePageUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/passwort-aendern");
  if (user.mfaRequired && !user.totpEnabled) redirect("/zwei-faktor");
  return user;
}

export async function requirePagePermission(...perms: Permission[]): Promise<CurrentUser> {
  const user = await requirePageUser();
  if (!can(user, ...perms)) redirect("/kein-zugriff");
  return user;
}

/** Für Server Actions / Route Handler: wirft Fehler statt umzuleiten. */
export async function requireActionUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthenticatedError();
  return user;
}

export async function requireActionPermission(...perms: Permission[]): Promise<CurrentUser> {
  const user = await requireActionUser();
  if (user.mustChangePassword) throw new ForbiddenError("Bitte zuerst das Passwort ändern.");
  if (user.mfaRequired && !user.totpEnabled) throw new ForbiddenError("Bitte zuerst die Zwei-Faktor-Anmeldung einrichten.");
  assertCan(user, ...perms);
  return user;
}

export function assertCan(user: CurrentUser, ...perms: Permission[]): void {
  if (!can(user, ...perms)) throw new ForbiddenError();
}

/** IP-Adresse des Clients (hinter dem Reverse Proxy aus X-Forwarded-For). */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return h.get("x-real-ip")?.slice(0, 64) ?? null;
}

export async function clientUserAgent(): Promise<string | null> {
  const h = await headers();
  return h.get("user-agent");
}
