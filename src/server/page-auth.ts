import { cookies } from "next/headers";
import { authMode, listEnterableCenters, resolveSession } from "./auth";
import { prisma } from "./db";
import { ensureDefaultCenter, isMultiCenterEnabled } from "./system-config";

export async function resolvePageAuth() {
  const mode = authMode();
  const jar = await cookies();
  const multiCenter = await isMultiCenterEnabled().catch(() => false);
  if (!multiCenter) {
    const center = await ensureDefaultCenter().catch(() => null);
    if (mode === "demo") {
      const userId = jar.get("yz_user")?.value || null;
      if (!userId) return { mode, userId: null as string | null, center, centers: [] as { code: string; name: string; accessMode?: string }[], accountKind: null as string | null, accessMode: null, multiCenter: false };
      return { mode, userId, center, centers: [] as { code: string; name: string; accessMode?: string }[], accountKind: null as string | null, accessMode: "MEMBER" as const, multiCenter: false };
    }
    const token = jar.get("yz_session")?.value;
    const session = token ? await resolveSession(token) : null;
    if (!session) return { mode, userId: null as string | null, center: null, centers: [], accountKind: null, accessMode: null, multiCenter: false };
    return {
      mode,
      userId: session.userId,
      center: session.center,
      centers: [],
      accountKind: session.user.accountKind,
      accessMode: "MEMBER" as const,
      multiCenter: false,
    };
  }
  if (mode === "demo") {
    const userId = jar.get("yz_user")?.value || null;
    if (!userId) return { mode, userId: null as string | null, center: null, centers: [] as { code: string; name: string; accessMode?: string }[], accountKind: null as string | null, accessMode: null, multiCenter: true };
    const code = jar.get("yz_center")?.value;
    const center = code ? await prisma.center.findUnique({ where: { code } }) : null;
    const centers = await listEnterableCenters(userId).catch(() => []);
    return { mode, userId, center, centers, accountKind: null as string | null, accessMode: "MEMBER" as const, multiCenter: true };
  }
  const token = jar.get("yz_session")?.value;
  const session = token ? await resolveSession(token) : null;
  if (!session) return { mode, userId: null as string | null, center: null, centers: [], accountKind: null, accessMode: null, multiCenter: true };
  const centers = await listEnterableCenters(session.userId);
  return {
    mode,
    userId: session.userId,
    center: session.center,
    centers,
    accountKind: session.user.accountKind,
    accessMode: session.accessMode,
    multiCenter: true,
  };
}
