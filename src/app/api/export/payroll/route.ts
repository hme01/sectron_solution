import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth/guard";
import { payrollCsv } from "@/server/services/reports";
import { audit } from "@/server/audit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "data.export", "payroll.view")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const year = Number(new URL(req.url).searchParams.get("jahr"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "Ungültiges Jahr" }, { status: 400 });
  const csv = await payrollCsv(year);
  await audit({ userId: user.id, username: user.username, action: "DATA_EXPORT", entityType: "Payslip", entityId: String(year), summary: `Abrechnungsdaten ${year} als CSV exportiert` });
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="Lohnjournal_${year}.csv"`, "Cache-Control": "private, no-store" },
  });
}
