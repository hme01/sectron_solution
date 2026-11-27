import { requirePageUser, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getSecuritySettings } from "@/server/settings";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { SessionWatcher } from "@/components/layout/session-watcher";
import { logoutAction } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const [company, settings] = await Promise.all([prisma.company.findFirst({ select: { name: true } }), getSecuritySettings()]);
  const items = NAV_ITEMS.filter((i) => can(user, i.permission));
  return (
    <div className="min-h-screen">
      <AppSidebar items={items} user={{ displayName: user.displayName, roleName: user.roleName }} companyName={company?.name ?? "Firma noch nicht erfasst"} logoutAction={logoutAction} />
      <SessionWatcher timeoutMinutes={settings.sessionTimeoutMinutes} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
