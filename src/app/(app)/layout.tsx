import { requirePageUser, can } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getSecuritySettings } from "@/server/settings";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { SearchBox } from "@/components/layout/search-box";
import { SessionWatcher } from "@/components/layout/session-watcher";
import { logoutAction } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const [company, settings] = await Promise.all([prisma.company.findFirst({ select: { name: true } }), getSecuritySettings()]);
  const items = NAV_ITEMS.filter((i) => can(user, i.permission));
  return (
    <div className="min-h-dvh">
      <AppSidebar items={items} user={{ displayName: user.displayName, roleName: user.roleName }} companyName={company?.name ?? "Firma noch nicht erfasst"} logoutAction={logoutAction} />
      <SessionWatcher timeoutMinutes={settings.sessionTimeoutMinutes} />
      <main className="lg:pl-64 3xl:pl-72">
        <div className="mx-auto hidden w-full max-w-7xl justify-end px-8 pt-4 lg:flex 2xl:max-w-[96rem]"><SearchBox className="w-full max-w-md" /></div>
        <div className="mx-auto w-full max-w-7xl px-[max(1rem,env(safe-area-inset-left))] py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8 lg:pb-8 lg:pt-4 2xl:max-w-[96rem]">{children}</div>
      </main>
    </div>
  );
}
