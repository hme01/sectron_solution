import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import { can, getCurrentUser } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { safeBackupPath } from "@/server/backup/backup";
import { audit } from "@/server/audit";

export const dynamic = "force-dynamic";

/** Download einer (verschlüsselten) Backup-Datei – z. B. für die Auslagerung auf ein externes Medium. */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "backups.manage")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const { file } = await ctx.params;
  let path: string;
  try {
    path = safeBackupPath(env().BACKUP_DIR, file);
  } catch {
    return NextResponse.json({ error: "Ungültiger Dateiname" }, { status: 400 });
  }
  const data = await fs.readFile(path).catch(() => null);
  if (!data) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  await audit({ userId: user.id, username: user.username, action: "BACKUP_DOWNLOADED", entityType: "Backup", entityId: file, summary: `Backup ${file} heruntergeladen` });
  return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "private, no-store" } });
}
