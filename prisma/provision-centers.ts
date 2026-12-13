import type { PrismaClient } from "@prisma/client";
import { ROLES } from "../src/domain/catalog";

export const CENTERS = [
  { id: "center-hq", code: "hq", name: "集团总部", brandTitle: "元征合同风控 · 集团总部", brandSubtitle: "深圳市元征科技股份有限公司" },
  { id: "center-south", code: "south", name: "华南分子公司", brandTitle: "元征合同风控 · 华南分子公司", brandSubtitle: "元征科技（华南）有限公司" },
  { id: "center-overseas", code: "overseas", name: "海外事业部", brandTitle: "元征合同风控 · 海外事业部", brandSubtitle: "Launch Overseas Division" },
] as const;

const BOUNDARY: Record<string, string> = {
  "ROLE-01": "ASSIGNED",
  "ROLE-02": "DEPARTMENT",
  "ROLE-03": "ASSIGNED",
  "ROLE-04": "ENTITY",
  "ROLE-05": "ENTITY",
  "ROLE-06": "ASSIGNED",
  "ROLE-07": "ASSIGNED",
  "ROLE-08": "ASSIGNED",
  "ROLE-09": "ENTITY",
  "ROLE-10": "ENTITY",
  "ROLE-11": "ENTITY",
  "ROLE-12": "ENTITY",
};

export async function upsertCenterDefinitions(prisma: PrismaClient) {
  for (const center of CENTERS) {
    const saved = await prisma.center.upsert({
      where: { code: center.code },
      update: { name: center.name, brandTitle: center.brandTitle, brandSubtitle: center.brandSubtitle, active: true },
      create: center,
    });
    for (const role of ROLES) {
      await prisma.centerRoleMap.upsert({
        where: { centerId_roleCode: { centerId: saved.id, roleCode: role.code } },
        update: { displayName: role.name },
        create: {
          id: `crm_${saved.code}_${role.code}`,
          centerId: saved.id,
          roleCode: role.code,
          displayName: role.name,
          dataBoundary: BOUNDARY[role.code] || "ENTITY",
        },
      });
    }
  }
}

export async function bindUnscopedEntities(prisma: PrismaClient) {
  const hq = await prisma.center.findUnique({ where: { code: "hq" } });
  if (!hq) return 0;
  const bound = new Set((await prisma.centerOrgScope.findMany()).map((row) => row.legalEntityId).filter((id): id is string => !!id));
  const entities = await prisma.legalEntity.findMany();
  let created = 0;
  for (const entity of entities) {
    if (bound.has(entity.id)) continue;
    await prisma.centerOrgScope.create({ data: { id: `scope_hq_${entity.id}`, centerId: hq.id, legalEntityId: entity.id } });
    created += 1;
  }
  return created;
}

export async function backfillContractCenters(prisma: PrismaClient) {
  const scopes = await prisma.centerOrgScope.findMany();
  const contracts = await prisma.contract.findMany({ where: { centerId: null } });
  let updated = 0;
  for (const contract of contracts) {
    const match = scopes.find((row) => row.legalEntityId && row.legalEntityId === contract.legalEntityId)
      || scopes.find((row) => row.departmentId && row.departmentId === contract.departmentId);
    if (!match) continue;
    await prisma.contract.update({ where: { id: contract.id }, data: { centerId: match.centerId } });
    updated += 1;
  }
  return updated;
}

export async function backfillHomeCenters(prisma: PrismaClient) {
  const scopes = await prisma.centerOrgScope.findMany();
  const users = await prisma.user.findMany({ where: { homeCenterId: null } });
  let updated = 0;
  for (const user of users) {
    const match = scopes.find((row) => row.legalEntityId && row.legalEntityId === user.legalEntityId)
      || scopes.find((row) => row.departmentId && row.departmentId === user.departmentId);
    if (!match) continue;
    await prisma.user.update({ where: { id: user.id }, data: { homeCenterId: match.centerId } });
    updated += 1;
  }
  return updated;
}
