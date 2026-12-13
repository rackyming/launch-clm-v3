import { authMode, resolveSession } from "./auth";
import { contractWhereForCenter } from "./center-scope";
import { CLOSED_SCOPE, NO_CENTER, OPEN_SCOPE, peekCenter, type CenterScopeState } from "./request-context";
import { ensureDefaultCenter, isMultiCenterEnabled } from "./system-config";

export async function activeCenterScope(): Promise<CenterScopeState> {
  const peeked = peekCenter();
  if (peeked) return peeked;
  if (process.env.NODE_ENV === "test") return OPEN_SCOPE;
  try {
    if (!(await isMultiCenterEnabled())) {
      const center = await ensureDefaultCenter();
      return { centerId: center.id, enforce: false, accessMode: "MEMBER" };
    }
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    if (authMode() === "demo") {
      const code = jar.get("yz_center")?.value;
      if (!code) return OPEN_SCOPE;
      const { prisma } = await import("./db");
      const center = await prisma.center.findUnique({ where: { code } });
      if (!center?.active) return CLOSED_SCOPE;
      return { centerId: center.id, enforce: true, accessMode: "MEMBER" };
    }
    const token = jar.get("yz_session")?.value;
    if (!token) return CLOSED_SCOPE;
    const session = await resolveSession(token);
    if (!session) return CLOSED_SCOPE;
    return { centerId: session.centerId, enforce: true, accessMode: session.accessMode, userId: session.userId };
  } catch {
    return authMode() === "demo" ? OPEN_SCOPE : CLOSED_SCOPE;
  }
}

export async function currentContractWhere() {
  const state = await activeCenterScope();
  if (!state.enforce || !state.centerId) return undefined;
  if (state.centerId === NO_CENTER) return contractWhereForCenter(NO_CENTER);
  return contractWhereForCenter(state.centerId);
}
