import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Lock, Trash2, Unlock } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton, ActionForm, Field, SelectField, SubmitButton } from "@/components/forms";
import { UserStatusBadge } from "@/components/status-badges";
import { PERMISSION_GROUPS, PERMISSIONS, effectivePermissions } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/utils";
import { activeSessions } from "@/server/services/users";
import { ResetLinkButton } from "../user-form";
import {
  createResetLinkAction, deleteUserAction, resetMfaAction, revokeSessionAction, savePermissionOverridesAction, setTemporaryPasswordAction,
  setUserStatusAction, updateUserAction,
} from "../actions";

export const metadata = { title: "Benutzer bearbeiten" };

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePagePermission("users.manage");
  const { id } = await params;
  const user = await prisma.user.findUnique({ where: { id }, include: { role: { include: { permissions: true } }, permissionOverrides: true } });
  if (!user) notFound();
  const [roles, sessions] = await Promise.all([prisma.role.findMany({ orderBy: { name: "asc" } }), activeSessions(id)]);
  const rolePerms = new Set(user.role.permissions.map((p) => p.permission));
  const overrides = new Map(user.permissionOverrides.map((o) => [o.permission, o.granted]));
  const effective = effectivePermissions([...rolePerms], user.permissionOverrides);
  const isMe = me.id === user.id;

  return (
    <>
      <Link href="/admin/benutzer" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Benutzerverwaltung</Link>
      <PageHeader
        title={user.displayName}
        description={<span className="flex items-center gap-2">{user.username} · {user.email} · <UserStatusBadge status={user.status} /></span>}
        actions={
          !isMe && (
            <>
              {user.status === "DISABLED" ? (
                <ActionButton action={setUserStatusAction.bind(null, id, "ACTIVE")}><Unlock /> Zugang entsperren</ActionButton>
              ) : (
                <ActionButton action={setUserStatusAction.bind(null, id, "DISABLED")} confirmMessage="Zugang sperren? Alle Sitzungen des Benutzers werden beendet."><Lock /> Zugang sperren</ActionButton>
              )}
              <ActionButton action={deleteUserAction.bind(null, id)} variant="destructive" redirectTo="/admin/benutzer" confirmMessage="Benutzer endgültig löschen? Dies ist nur möglich, wenn keine aufbewahrungspflichtigen Vorgänge bestehen."><Trash2 /> Löschen</ActionButton>
            </>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Stammdaten</CardTitle></CardHeader>
          <CardContent>
            <ActionForm action={updateUserAction.bind(null, id)} className="grid gap-4">
              <Field name="username" label="Benutzername" defaultValue={user.username} required />
              <Field name="displayName" label="Name" defaultValue={user.displayName} required />
              <Field name="email" label="E-Mail-Adresse" type="email" defaultValue={user.email} required />
              <SelectField name="roleId" label="Rolle" options={roles.map((r) => ({ value: r.id, label: r.name }))} defaultValue={user.roleId} disabled={isMe} hint={isMe ? "Die eigene Rolle kann nicht geändert werden." : undefined} />
              {isMe && <input type="hidden" name="roleId" value={user.roleId} />}
              <div><SubmitButton>Speichern</SubmitButton></div>
            </ActionForm>
            <dl className="mt-6 grid gap-1 border-t pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Letzte Anmeldung</dt><dd>{formatDateTime(user.lastLoginAt)} {user.lastLoginIp ? `(${user.lastLoginIp})` : ""}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Passwort geändert</dt><dd>{formatDateTime(user.passwordChangedAt)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Fehlversuche</dt><dd>{user.failedLoginCount}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-muted-foreground">Zwei-Faktor-Anmeldung</dt><dd className="flex items-center gap-2">{user.totpEnabled ? "aktiv" : "nicht eingerichtet"}{user.totpEnabled && !isMe && <ActionButton action={resetMfaAction.bind(null, id)} variant="ghost" confirmMessage="Zwei-Faktor-Anmeldung dieses Benutzers zurücksetzen (z. B. bei verlorenem Smartphone)?">Zurücksetzen</ActionButton>}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Erstellt</dt><dd>{formatDateTime(user.createdAt)}</dd></div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Passwort zurücksetzen</CardTitle>
            <CardDescription>Empfohlen: persönlichen Einmal-Link erzeugen. Alternativ ein temporäres Passwort vergeben, das bei der nächsten Anmeldung geändert werden muss.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <ResetLinkButton action={createResetLinkAction.bind(null, id)} />
            <ActionForm action={setTemporaryPasswordAction.bind(null, id)} resetOnSuccess className="grid gap-3 border-t pt-4">
              <Field name="password" label="Temporäres Passwort" type="password" autoComplete="new-password" />
              <div><SubmitButton variant="outline">Temporäres Passwort setzen</SubmitButton></div>
            </ActionForm>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Individuelle Berechtigungen</CardTitle>
          <CardDescription>Standard ist die Rolle „{user.role.name}“. Hier können einzelne Rechte zusätzlich erlaubt oder entzogen werden.</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={savePermissionOverridesAction.bind(null, id)} className="grid gap-6">
            {PERMISSION_GROUPS.map((g) => (
              <div key={g.label}>
                <h4 className="mb-2 text-sm font-semibold">{g.label}</h4>
                <div className="grid gap-2">
                  {g.permissions.map((p) => {
                    const o = overrides.get(p);
                    const value = o === undefined ? "role" : o ? "grant" : "deny";
                    return (
                      <div key={p} className="grid items-center gap-2 rounded-md border px-3 py-2 sm:grid-cols-[1fr_auto_auto]">
                        <span className="text-sm">{PERMISSIONS[p]}</span>
                        <span className={`text-xs ${effective.has(p) ? "text-success" : "text-muted-foreground"}`}>
                          {effective.has(p) ? "wirksam: erlaubt" : "wirksam: nicht erlaubt"} {rolePerms.has(p) ? "(Rolle: ja)" : "(Rolle: nein)"}
                        </span>
                        <select name={`perm:${p}`} defaultValue={value} className="h-8 w-full rounded-md border bg-card px-2 text-sm sm:w-auto pointer-coarse:h-11">
                          <option value="role">wie Rolle</option>
                          <option value="grant">zusätzlich erlauben</option>
                          <option value="deny">entziehen</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            <div><SubmitButton>Berechtigungen speichern</SubmitButton></div>
          </ActionForm>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Aktive Sitzungen</CardTitle></CardHeader>
        <Table>
          <TableHeader>
            <TableRow><TableHead>Angemeldet seit</TableHead><TableHead>Zuletzt aktiv</TableHead><TableHead>IP</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {sessions.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Keine aktiven Sitzungen.</TableCell></TableRow>}
            {sessions.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{formatDateTime(s.createdAt)}</TableCell>
                <TableCell>{formatDateTime(s.lastActiveAt)}</TableCell>
                <TableCell>{s.ipAddress ?? "–"}</TableCell>
                <TableCell className="text-right">
                  {s.id !== me.sessionId && <ActionButton action={revokeSessionAction.bind(null, s.id)} variant="ghost">Beenden</ActionButton>}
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
