import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/forms";
import { PERMISSION_GROUPS, PERMISSIONS } from "@/lib/auth/permissions";
import { saveRolePermissionsAction } from "../benutzer/actions";

export const metadata = { title: "Rollen & Rechte" };

export default async function RolesPage() {
  await requirePagePermission("users.manage");
  const roles = await prisma.role.findMany({ include: { permissions: true, _count: { select: { users: true } } }, orderBy: { createdAt: "asc" } });
  return (
    <>
      <Link href="/admin/benutzer" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"><ArrowLeft className="size-4" /> Benutzerverwaltung</Link>
      <PageHeader title="Rollen & Rechte" description="Zentrale Rechteverwaltung. Alle Rechte werden serverseitig geprüft." />
      <div className="grid gap-6 xl:grid-cols-2">
        {roles.map((role) => {
          const set = new Set(role.permissions.map((p) => p.permission));
          const locked = role.key === "ADMIN";
          return (
            <Card key={role.id}>
              <CardHeader>
                <CardTitle>{role.name}</CardTitle>
                <CardDescription>{role.description} · {role._count.users} Benutzer</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={saveRolePermissionsAction.bind(null, role.id)} className="grid gap-4">
                  {PERMISSION_GROUPS.map((g) => (
                    <fieldset key={g.label} className="grid gap-1.5">
                      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</legend>
                      {g.permissions.map((p) => (
                        <label key={p} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name={`perm:${p}`} defaultChecked={set.has(p) || locked} disabled={locked} className="size-4 accent-[var(--primary)]" />
                          {PERMISSIONS[p]}
                        </label>
                      ))}
                    </fieldset>
                  ))}
                  {!locked && <div><SubmitButton>Rechte speichern</SubmitButton></div>}
                </ActionForm>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
