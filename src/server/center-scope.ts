import type { Prisma } from "@prisma/client";
import { NO_CENTER } from "./request-context";
import { prisma } from "./db";

export type CenterEntry = { kind: "MEMBER" | "GRANT"; scope: "MEMBER" | "READ" | "SWITCH" };

export function accessModeOf(entry: CenterEntry): "MEMBER" | "READ" | "SWITCH" {
  if (entry.kind === "MEMBER") return "MEMBER";
  return entry.scope === "READ" ? "READ" : "SWITCH";
}

export async function orgBounds(centerId: string) {
  const scopes = await prisma.centerOrgScope.findMany({ where: { centerId } });
  return {
    entityIds: scopes.map((row) => row.legalEntityId).filter((id): id is string => !!id),
    deptIds: scopes.map((row) => row.departmentId).filter((id): id is string => !!id),
  };
}

export async function contractWhereForCenter(centerId: string): Promise<Prisma.ContractWhereInput> {
  if (centerId === NO_CENTER) return { centerId: NO_CENTER };
  const bounds = await orgBounds(centerId);
  const or: Prisma.ContractWhereInput[] = [{ centerId }];
  if (bounds.entityIds.length) or.push({ centerId: null, legalEntityId: { in: bounds.entityIds } });
  if (bounds.deptIds.length) or.push({ centerId: null, departmentId: { in: bounds.deptIds } });
  return { OR: or };
}

export async function contractBelongsToCenter(
  contract: { centerId: string | null; legalEntityId: string; departmentId: string },
  centerId: string,
) {
  if (centerId === NO_CENTER) return false;
  if (contract.centerId) return contract.centerId === centerId;
  const bounds = await orgBounds(centerId);
  if (bounds.entityIds.includes(contract.legalEntityId)) return true;
  if (bounds.deptIds.includes(contract.departmentId)) return true;
  return false;
}

export async function isOrgMember(user: { legalEntityId: string; departmentId: string; homeCenterId: string | null }, centerId: string) {
  if (user.homeCenterId === centerId) return true;
  const bounds = await orgBounds(centerId);
  if (bounds.entityIds.includes(user.legalEntityId)) return true;
  if (bounds.deptIds.includes(user.departmentId)) return true;
  return false;
}

export async function userCanEnterCenter(userId: string, centerId: string, now = new Date()): Promise<CenterEntry | null> {
  const [user, center] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.center.findUnique({ where: { id: centerId } }),
  ]);
  if (!user?.active || !center?.active) return null;
  if (user.accountKind === "SUPER_ADMIN") return { kind: "MEMBER", scope: "MEMBER" };
  if (await isOrgMember(user, centerId)) return { kind: "MEMBER", scope: "MEMBER" };
  const grant = await prisma.centerUserAccess.findFirst({
    where: {
      userId,
      centerId,
      active: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
  });
  if (!grant) return null;
  return { kind: "GRANT", scope: grant.scope === "READ" ? "READ" : "SWITCH" };
}

export async function boundaryFor(centerId: string, roleCode: string) {
  if (!centerId || centerId === NO_CENTER) return null;
  const row = await prisma.centerRoleMap.findUnique({ where: { centerId_roleCode: { centerId, roleCode } } });
  return row?.dataBoundary ?? null;
}

export function publicCenter(center: { id: string; code: string; name: string; brandTitle: string; brandSubtitle: string }) {
  return { id: center.id, code: center.code, name: center.name, brandTitle: center.brandTitle, brandSubtitle: center.brandSubtitle };
}

export function publicUser(user: {
  id: string;
  name: string;
  roleCode: string;
  title: string;
  departmentId: string;
  legalEntityId: string;
  email: string;
  active: boolean;
  accountKind: string;
  homeCenterId: string | null;
  department?: { id: string; name: string } | null;
}) {
  return {
    id: user.id,
    name: user.name,
    roleCode: user.roleCode,
    title: user.title,
    departmentId: user.departmentId,
    legalEntityId: user.legalEntityId,
    email: user.email,
    active: user.active,
    accountKind: user.accountKind,
    homeCenterId: user.homeCenterId,
    department: user.department ? { id: user.department.id, name: user.department.name } : null,
  };
}
