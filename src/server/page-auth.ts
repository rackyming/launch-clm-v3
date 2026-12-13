import { cookies } from "next/headers";
import { authMode, listEnterableCenters, resolveSession } from "./auth";
import { prisma } from "./db";

export async function resolvePageAuth() {
  const mode = authMode();
  const jar = await cookies();
  if (mode === "demo") {
    const userId = jar.get("yz_user")?.value || "user-li";
    const code = jar.get("yz_center")?.value;
    const center = code ? await prisma.center.findUnique({ where: { code } }) : null;
    const centers = await listEnterableCenters(userId).catch(() => []);
    return { mode, userId, center, centers, accountKind: null as string | null, accessMode: "MEMBER" as const };
  }
  const token = jar.get("yz_session")?.value;
  const session = token ? await resolveSession(token) : null;
  if (!session) return { mode, userId: null as string | null, center: null, centers: [], accountKind: null, accessMode: null };
  const centers = await listEnterableCenters(session.userId);
  return {
    mode,
    userId: session.userId,
    center: session.center,
    centers,
    accountKind: session.user.accountKind,
    accessMode: session.accessMode,
  };
}
