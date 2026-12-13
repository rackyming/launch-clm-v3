import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { resolvePageAuth } from "@/server/page-auth";
import { loadMenu } from "@/server/menu";
import { currentUser, listUsers } from "@/server/queries";

export const dynamic = "force-dynamic";

export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  const auth = await resolvePageAuth();
  if (!auth.userId) redirect("/login");
  const user = await currentUser(auth.userId);
  const users = auth.mode === "demo" ? await listUsers() : [];
  const menu = await loadMenu(auth.userId);
  return (
    <Shell
      menu={{
        groups: menu.groups.map((group) => ({ title: group.title, items: group.items.map((item) => ({ id: item.id, label: item.label, badge: item.badge })) })),
        tabs: menu.tabs.map((tab) => ({ id: tab.id, label: tab.label })),
        visibleCount: menu.visibleCount,
        total: menu.total,
      }}
      demo={auth.mode === "demo"}
      user={user}
      users={users.map((item) => ({ id: item.id, name: item.name, roleCode: item.roleCode, title: item.title }))}
      center={auth.center ? { code: auth.center.code, name: auth.center.name, brandTitle: auth.center.brandTitle, brandSubtitle: auth.center.brandSubtitle } : null}
      centers={auth.multiCenter ? auth.centers.map((item) => ({ code: item.code, name: item.name })) : []}
      multiCenter={auth.multiCenter}
    >
      {children}
    </Shell>
  );
}
