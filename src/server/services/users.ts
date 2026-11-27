import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashPassword, validatePasswordPolicy } from "@/lib/auth/password";
import { revokeAllUserSessions, revokeSession } from "@/lib/auth/session";
import { isPermission, type Permission } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/guard";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import { createUserTokenLink } from "./auth";

export const userInputSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Mindestens 3 Zeichen.")
    .max(40)
    .regex(/^[a-z0-9._-]+$/, "Nur Kleinbuchstaben, Ziffern, Punkt, Binde- und Unterstrich."),
  email: z.string().trim().toLowerCase().email("Ungültige E-Mail-Adresse.").max(200),
  displayName: z.string().trim().min(2, "Bitte einen Namen angeben.").max(100),
  roleId: z.string().min(1, "Bitte eine Rolle wählen."),
});

async function assertNotLastAdmin(userId: string, change: "disable" | "role" | "delete") {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
  if (!user || user.role.key !== "ADMIN" || user.status !== "ACTIVE") return;
  const admins = await prisma.user.count({ where: { status: "ACTIVE", role: { key: "ADMIN" } } });
  if (admins <= 1) {
    const what = change === "disable" ? "gesperrt" : change === "delete" ? "gelöscht" : "herabgestuft";
    throw new UserError(`Der letzte aktive Administrator kann nicht ${what} werden.`);
  }
}

export async function createUser(
  actor: CurrentUser,
  input: z.infer<typeof userInputSchema>,
  mode: "invite" | "password",
  password: string | undefined,
  ip: string | null,
): Promise<{ id: string; link?: string }> {
  const data = userInputSchema.parse(input);
  const clash = await prisma.user.findFirst({ where: { OR: [{ username: data.username }, { email: data.email }] } });
  if (clash) {
    throw new UserError("Benutzername oder E-Mail bereits vergeben.", clash.username === data.username ? { username: "Bereits vergeben." } : { email: "Bereits vergeben." });
  }
  await prisma.role.findUniqueOrThrow({ where: { id: data.roleId } });
  let passwordHash: string | null = null;
  if (mode === "password") {
    const policy = validatePasswordPolicy(password ?? "", { username: data.username, email: data.email });
    if (policy) throw new UserError(policy, { password: policy });
    passwordHash = await hashPassword(password!);
  }
  const user = await prisma.user.create({
    data: { ...data, passwordHash, status: mode === "invite" ? "INVITED" : "ACTIVE", mustChangePassword: mode === "password" },
  });
  await audit({ userId: actor.id, username: actor.username, action: "USER_CREATED", entityType: "User", entityId: user.id, summary: `Benutzer ${user.username} angelegt (${mode === "invite" ? "Einladung" : "Startpasswort"})`, ipAddress: ip });
  if (mode === "invite") {
    const { link } = await createUserTokenLink(user.id, "INVITE", actor.id);
    return { id: user.id, link };
  }
  return { id: user.id };
}

export async function updateUser(actor: CurrentUser, id: string, input: z.infer<typeof userInputSchema>, ip: string | null) {
  const data = userInputSchema.parse(input);
  const before = await prisma.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
  if (before.roleId !== data.roleId) {
    await assertNotLastAdmin(id, "role");
    if (id === actor.id) throw new UserError("Die eigene Rolle kann nicht geändert werden.");
  }
  const clash = await prisma.user.findFirst({ where: { NOT: { id }, OR: [{ username: data.username }, { email: data.email }] } });
  if (clash) throw new UserError("Benutzername oder E-Mail bereits vergeben.");
  await prisma.user.update({ where: { id }, data });
  if (before.roleId !== data.roleId) await revokeAllUserSessions(id);
  await audit({
    userId: actor.id, username: actor.username, action: "USER_UPDATED", entityType: "User", entityId: id,
    summary: `Benutzer ${data.username} bearbeitet`,
    details: { vorher: { email: before.email, displayName: before.displayName, roleId: before.roleId }, nachher: data },
    ipAddress: ip,
  });
}

export async function setUserStatus(actor: CurrentUser, id: string, status: "ACTIVE" | "DISABLED", ip: string | null) {
  if (id === actor.id) throw new UserError("Das eigene Konto kann nicht gesperrt werden.");
  if (status === "DISABLED") await assertNotLastAdmin(id, "disable");
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });
  if (status === "ACTIVE" && !user.passwordHash) throw new UserError("Der Benutzer hat noch kein Passwort. Bitte eine Einladung bzw. einen Passwort-Link erzeugen.");
  await prisma.user.update({ where: { id }, data: { status, failedLoginCount: 0, lockedUntil: null } });
  if (status === "DISABLED") await revokeAllUserSessions(id);
  await audit({ userId: actor.id, username: actor.username, action: status === "DISABLED" ? "USER_DISABLED" : "USER_ENABLED", entityType: "User", entityId: id, summary: `Benutzer ${user.username} ${status === "DISABLED" ? "gesperrt" : "entsperrt"}`, ipAddress: ip });
}

export async function createResetLink(actor: CurrentUser, id: string, ip: string | null) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });
  if (user.status === "DISABLED") throw new UserError("Gesperrte Benutzer bitte zuerst entsperren.");
  const res = await createUserTokenLink(id, user.status === "INVITED" ? "INVITE" : "PASSWORD_RESET", actor.id);
  await audit({ userId: actor.id, username: actor.username, action: "PASSWORD_RESET_LINK", entityType: "User", entityId: id, summary: `Passwort-Link für ${user.username} erzeugt`, ipAddress: ip });
  return res;
}

export async function setTemporaryPassword(actor: CurrentUser, id: string, password: string, ip: string | null) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id } });
  const policy = validatePasswordPolicy(password, { username: user.username, email: user.email });
  if (policy) throw new UserError(policy, { password: policy });
  await prisma.user.update({
    where: { id },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true, status: user.status === "INVITED" ? "ACTIVE" : user.status, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() },
  });
  await revokeAllUserSessions(id);
  await audit({ userId: actor.id, username: actor.username, action: "PASSWORD_RESET_ADMIN", entityType: "User", entityId: id, summary: `Temporäres Passwort für ${user.username} gesetzt`, ipAddress: ip });
}

/**
 * Löschen ist nur möglich, wenn der Benutzer keine aufbewahrungspflichtigen
 * Vorgänge (Abrechnungen erstellt/geprüft/abgeschlossen) verantwortet hat.
 * Andernfalls wird er gesperrt statt gelöscht. Audit-Einträge behalten den Benutzernamen.
 */
export async function deleteUser(actor: CurrentUser, id: string, ip: string | null) {
  if (id === actor.id) throw new UserError("Das eigene Konto kann nicht gelöscht werden.");
  await assertNotLastAdmin(id, "delete");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id },
    include: { _count: { select: { payslipsCreated: true, payslipsChecked: true, payslipsFinalized: true } } },
  });
  const refs = user._count.payslipsCreated + user._count.payslipsChecked + user._count.payslipsFinalized;
  if (refs > 0) {
    throw new UserError(`Der Benutzer ist an ${refs} Abrechnungsvorgängen beteiligt, die der gesetzlichen Aufbewahrungspflicht unterliegen. Bitte den Zugang sperren statt löschen.`);
  }
  await prisma.user.delete({ where: { id } });
  await audit({ userId: actor.id, username: actor.username, action: "USER_DELETED", entityType: "User", entityId: id, summary: `Benutzer ${user.username} gelöscht`, ipAddress: ip });
}

export async function setPermissionOverrides(actor: CurrentUser, id: string, overrides: Record<string, "role" | "grant" | "deny">, ip: string | null) {
  const entries = Object.entries(overrides).filter(([p]) => isPermission(p)) as [Permission, "role" | "grant" | "deny"][];
  if (id === actor.id && entries.some(([p, v]) => p === "users.manage" && v === "deny")) {
    throw new UserError("Die eigene Benutzerverwaltungs-Berechtigung kann nicht entzogen werden.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
    const data = entries.filter(([, v]) => v !== "role").map(([permission, v]) => ({ userId: id, permission, granted: v === "grant" }));
    if (data.length) await tx.userPermissionOverride.createMany({ data });
    await audit({ userId: actor.id, username: actor.username, action: "USER_PERMISSIONS", entityType: "User", entityId: id, summary: "Individuelle Berechtigungen geändert", details: Object.fromEntries(data.map((d) => [d.permission, d.granted ? "erlaubt" : "entzogen"])), ipAddress: ip }, tx);
  });
}

export async function setRolePermissions(actor: CurrentUser, roleId: string, permissions: string[], ip: string | null) {
  const role = await prisma.role.findUniqueOrThrow({ where: { id: roleId } });
  if (role.key === "ADMIN") throw new UserError("Die Rolle Administrator hat immer alle Rechte.");
  const valid = permissions.filter(isPermission);
  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (valid.length) await tx.rolePermission.createMany({ data: valid.map((permission) => ({ roleId, permission })) });
    await audit({ userId: actor.id, username: actor.username, action: "ROLE_PERMISSIONS", entityType: "Role", entityId: roleId, summary: `Rechte der Rolle ${role.name} geändert`, details: { rechte: valid }, ipAddress: ip }, tx);
  });
}

export async function adminRevokeSession(actor: CurrentUser, sessionId: string, ip: string | null) {
  const s = await prisma.session.findUnique({ where: { id: sessionId }, include: { user: true } });
  if (!s) throw new UserError("Sitzung nicht gefunden.");
  await revokeSession(sessionId);
  await audit({ userId: actor.id, username: actor.username, action: "SESSION_REVOKED", entityType: "Session", entityId: s.userId, summary: `Sitzung von ${s.user.username} beendet`, ipAddress: ip });
}

export async function activeSessions(userId?: string) {
  const settings = await import("@/server/settings").then((m) => m.getSecuritySettings());
  const since = new Date(Date.now() - settings.sessionTimeoutMinutes * 60_000);
  return prisma.session.findMany({
    where: { revokedAt: null, expiresAt: { gt: new Date() }, lastActiveAt: { gt: since }, ...(userId ? { userId } : {}) },
    include: { user: { select: { username: true, displayName: true } } },
    orderBy: { lastActiveAt: "desc" },
  });
}
