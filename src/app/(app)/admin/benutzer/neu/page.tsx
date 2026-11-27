import { requirePagePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { NewUserForm } from "../user-form";
import { createUserAction } from "../actions";

export const metadata = { title: "Benutzer hinzufügen" };

export default async function NewUserPage() {
  await requirePagePermission("users.manage");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader title="Benutzer hinzufügen" description="Jede Person erhält ein eigenes Benutzerkonto – keine gemeinsamen Zugänge." />
      <Card className="max-w-3xl">
        <CardContent className="pt-6">
          <NewUserForm roles={roles.map((r) => ({ value: r.id, label: r.name }))} action={createUserAction} />
        </CardContent>
      </Card>
    </>
  );
}
