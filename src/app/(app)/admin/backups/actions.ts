"use server";

import { clientIp, requireActionPermission } from "@/lib/auth/guard";
import { runAction, type ActionResult } from "@/server/action";
import { env } from "@/lib/env";
import { audit } from "@/server/audit";
import { createBackup, safeBackupPath, verifyBackup } from "@/server/backup/backup";

export async function createBackupAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("backups.manage");
    const m = await createBackup({ databaseUrl: env().DATABASE_URL, backupDir: env().BACKUP_DIR, kind: "manual" });
    await audit({ userId: actor.id, username: actor.username, action: "BACKUP_CREATED", entityType: "Backup", entityId: m.file, summary: `Backup ${m.file} erstellt`, ipAddress: await clientIp() });
    return { ok: true, message: `Backup erstellt: ${m.file}` };
  });
}

export async function verifyBackupAction(file: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActionPermission("backups.manage");
    const res = await verifyBackup(safeBackupPath(env().BACKUP_DIR, file), env().DATABASE_URL);
    await audit({ userId: actor.id, username: actor.username, action: "BACKUP_VERIFIED", entityType: "Backup", entityId: file, summary: `Wiederherstellungstest ${file}: ${res.ok ? "erfolgreich" : "fehlgeschlagen"}`, details: res, ipAddress: await clientIp() });
    return res.ok ? { ok: true, message: res.message } : { ok: false, error: `${res.message} ${res.mismatches.join("; ")}` };
  });
}
