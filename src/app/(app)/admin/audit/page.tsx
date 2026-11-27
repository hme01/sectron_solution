import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Audit-Protokoll" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; seite?: string }> }) {
  await requirePagePermission("audit.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.seite) || 1);
  const where: Prisma.AuditLogWhereInput = sp.q
    ? { OR: [{ summary: { contains: sp.q, mode: "insensitive" } }, { username: { contains: sp.q, mode: "insensitive" } }, { action: { contains: sp.q, mode: "insensitive" } }] }
    : {};
  const [rows, count] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, skip: (page - 1) * 100 }),
    prisma.auditLog.count({ where }),
  ]);
  return (
    <>
      <PageHeader title="Audit-Protokoll" description="Nachvollziehbarkeit aller wichtigen Änderungen. Sensible Werte werden maskiert protokolliert." />
      <form className="mb-4 flex gap-2">
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Suche nach Benutzer, Aktion oder Text" className="max-w-md" />
        <Button type="submit" variant="secondary">Suchen</Button>
      </form>
      <Card>
        <Table>
          <TableHeader><TableRow><TableHead>Zeitpunkt</TableHead><TableHead>Benutzer</TableHead><TableHead>Aktion</TableHead><TableHead>Beschreibung</TableHead><TableHead>Details</TableHead><TableHead>IP</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id.toString()}>
                <TableCell className="text-xs">{formatDateTime(r.createdAt)}</TableCell>
                <TableCell>{r.username ?? "System"}</TableCell>
                <TableCell className="font-mono text-xs">{r.action}</TableCell>
                <TableCell className="whitespace-normal">{r.summary}</TableCell>
                <TableCell className="max-w-xs">
                  {r.details ? <details><summary className="cursor-pointer text-xs text-primary">anzeigen</summary><pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-[11px]">{JSON.stringify(r.details, null, 1)}</pre></details> : ""}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{r.ipAddress ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
        <span>{count} Einträge · Seite {page}</span>
        <div className="flex gap-2">
          {page > 1 && <Button variant="outline" size="sm" asChild><a href={`?q=${encodeURIComponent(sp.q ?? "")}&seite=${page - 1}`}>Zurück</a></Button>}
          {page * 100 < count && <Button variant="outline" size="sm" asChild><a href={`?q=${encodeURIComponent(sp.q ?? "")}&seite=${page + 1}`}>Weiter</a></Button>}
        </div>
      </div>
    </>
  );
}
