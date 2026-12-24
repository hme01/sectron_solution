import { requirePagePermission, can } from "@/lib/auth/guard";
import { PageHeader } from "@/components/page-header";
import { listTrash } from "@/server/services/trash";
import { TrashList } from "./trash-list";

export const metadata = { title: "Papierkorb" };

export default async function TrashPage() {
  const user = await requirePagePermission("records.delete");
  const items = await listTrash(user);
  return (
    <>
      <PageHeader title="Papierkorb" description="Gelöschtes bleibt hier, bis Sie es wiederherstellen oder endgültig löschen. Abgeschlossene Abrechnungen sind davon nie betroffen." />
      <TrashList items={items.map((t) => ({ ...t, deletedAt: t.deletedAt.toISOString() }))} purge={can(user, "records.purge")} />
    </>
  );
}
