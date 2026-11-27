import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { readDocument } from "@/server/services/documents";
import { renderPayslipPdf } from "@/lib/pdf/payslip";
import { vacationSummary } from "@/server/services/vacation";
import { audit } from "@/server/audit";
import type { PayrollResult } from "@/lib/payroll/engine/types";
import type { PayslipInput, MasterDataSnapshot } from "@/server/services/payroll";
import type { CompanySnapshot } from "@/server/services/company";

export const dynamic = "force-dynamic";

/**
 * PDF einer Abrechnung. Abgeschlossene Abrechnungen liefern das archivierte,
 * unveränderliche Dokument (Integritätsprüfung per SHA-256); Entwürfe eine
 * Vorschau mit Wasserzeichen „ENTWURF“.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!can(user, "payroll.view", "payroll.pdf")) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const { id } = await ctx.params;
  const p = await prisma.payslip.findUnique({ where: { id }, include: { employee: { select: { personnelNumber: true } } } });
  if (!p) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });

  const headers = { "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

  if (p.pdfDocumentId) {
    const doc = await readDocument(p.pdfDocumentId);
    if (!doc) return NextResponse.json({ error: "Dokument fehlt" }, { status: 404 });
    await audit({ userId: user.id, username: user.username, action: "PDF_DOWNLOADED", entityType: "Payslip", entityId: id, summary: `PDF ${p.month}/${p.year} (${p.employee.personnelNumber}) abgerufen` });
    return new NextResponse(new Uint8Array(doc.data), { headers: { ...headers, "Content-Disposition": `attachment; filename="${doc.filename}"` } });
  }
  if (!p.result || !p.masterDataSnapshot || !p.companySnapshot) return NextResponse.json({ error: "Noch nicht berechnet" }, { status: 409 });
  const pdf = await renderPayslipPdf({
    payslip: { id: p.id, year: p.year, month: p.month, version: p.version, correctionReason: p.correctionReason, finalizedAt: null },
    result: p.result as unknown as PayrollResult,
    master: p.masterDataSnapshot as unknown as MasterDataSnapshot,
    company: p.companySnapshot as unknown as CompanySnapshot,
    time: (p.input as unknown as PayslipInput).time,
    vacation: await vacationSummary(p.employeeId, p.year, p.month),
    draft: true,
  });
  return new NextResponse(new Uint8Array(pdf), { headers: { ...headers, "Content-Disposition": `inline; filename="Entwurf_${p.year}-${String(p.month).padStart(2, "0")}_${p.employee.personnelNumber}.pdf"` } });
}
