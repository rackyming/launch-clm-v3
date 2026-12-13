import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { resolvePageAuth } from "@/server/page-auth";
import { currentUser, listUsers } from "@/server/queries";

export const dynamic = "force-dynamic";

export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  const auth = await resolvePageAuth();
  if (!auth.userId) redirect("/login");
  const user = await currentUser(auth.userId);
  const users = auth.mode === "demo" ? await listUsers() : [];
  return (
    <Shell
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
