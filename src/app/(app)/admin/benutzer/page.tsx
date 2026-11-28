import Link from "next/link";
import { Plus, ShieldCheck } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserStatusBadge } from "@/components/status-badges";
import { ActionButton } from "@/components/forms";
import { formatDate, formatDateTime } from "@/lib/utils";
import { activeSessions } from "@/server/services/users";
import { revokeSessionAction } from "./actions";

export const metadata = { title: "Benutzerverwaltung" };

export default async function UsersPage() {
  const me = await requirePagePermission("users.manage");
  const [users, sessions] = await Promise.all([
    prisma.user.findMany({ include: { role: true }, orderBy: [{ status: "asc" }, { username: "asc" }] }),
    activeSessions(),
  ]);
  return (
    <>
      <PageHeader
        title="Benutzerverwaltung"
        description="Persönliche Benutzerkonten, Rollen und aktive Sitzungen."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/admin/rollen"><ShieldCheck /> Rollen & Rechte</Link>
            </Button>
            <Button asChild>
              <Link href="/admin/benutzer/neu"><Plus /> Benutzer hinzufügen</Link>
            </Button>
          </>
        }
      />
      <div className="grid gap-2 md:hidden">
        {users.map((u) => (
          <Link key={u.id} href={`/admin/benutzer/${u.id}`} className="rounded-xl border bg-card px-4 py-3 shadow-xs active:bg-accent">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate font-medium">{u.displayName}{u.id === me.id && <span className="ml-1 text-xs text-muted-foreground">(Sie)</span>}</span>
              <UserStatusBadge status={u.status} />
            </div>
            <div className="truncate text-xs text-muted-foreground">{u.username} · {u.role.name} · letzte Anmeldung {formatDateTime(u.lastLoginAt)}</div>
          </Link>
        ))}
      </div>
      <Card className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Benutzername</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>E-Mail-Adresse</TableHead>
              <TableHead>Rolle</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Letzte Anmeldung</TableHead>
              <TableHead>Erstellt</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.username}{u.id === me.id && <span className="ml-1 text-xs text-muted-foreground">(Sie)</span>}</TableCell>
                <TableCell>{u.displayName}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>{u.role.name}</TableCell>
                <TableCell>
                  <UserStatusBadge status={u.status} />
                  {u.lockedUntil && u.lockedUntil > new Date() && <span className="ml-1 text-xs text-destructive">temporär gesperrt</span>}
                </TableCell>
                <TableCell>{formatDateTime(u.lastLoginAt)}</TableCell>
                <TableCell>{formatDate(u.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={`/admin/benutzer/${u.id}`}>Bearbeiten</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Aktive Sitzungen</CardTitle>
          <CardDescription>Alle derzeit angemeldeten Benutzer. Sitzungen enden automatisch nach Inaktivität.</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Benutzer</TableHead>
              <TableHead>Angemeldet seit</TableHead>
              <TableHead>Zuletzt aktiv</TableHead>
              <TableHead>IP-Adresse</TableHead>
              <TableHead>Browser</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{s.user.displayName} <span className="text-muted-foreground">({s.user.username})</span></TableCell>
                <TableCell>{formatDateTime(s.createdAt)}</TableCell>
                <TableCell>{formatDateTime(s.lastActiveAt)}</TableCell>
                <TableCell>{s.ipAddress ?? "–"}</TableCell>
                <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{s.userAgent ?? "–"}</TableCell>
                <TableCell className="text-right">
                  {s.id === me.sessionId ? (
                    <span className="text-xs text-muted-foreground">diese Sitzung</span>
                  ) : (
                    <ActionButton action={revokeSessionAction.bind(null, s.id)} confirmMessage="Sitzung wirklich beenden?" variant="ghost">Beenden</ActionButton>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <CardContent />
      </Card>
    </>
  );
}
