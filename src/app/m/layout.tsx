import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { currentUser, listUsers } from "@/server/queries";

export const dynamic = "force-dynamic";

export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const userId = jar.get("yz_user")?.value || "user-li";
  const [user, users] = await Promise.all([currentUser(userId), listUsers()]);
  return (
    <Shell user={user} users={users.map((item) => ({ id: item.id, name: item.name, roleCode: item.roleCode, title: item.title }))}>
      {children}
    </Shell>
  );
}

