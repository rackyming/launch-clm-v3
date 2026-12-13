import type { PrismaClient } from "@prisma/client";
import { ROLES } from "../domain/catalog";

export const DEFAULT_CENTER_CODE = "default";
export const DEFAULT_CENTER_ID = "center-default";
export const MULTI_CENTER_KEY = "multi_center_enabled";
export const DEFAULT_CENTER_CODE_KEY = "default_center_code";

const ROLE_BOUNDARY: Record<string, string> = {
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

export async function seedRoleMaps(db: PrismaClient, center: { id: string; code: string }) {
  const existing = await db.centerRoleMap.count({ where: { centerId: center.id } });
  if (existing >= ROLES.length) return;
  for (const role of ROLES) {
    await db.centerRoleMap.upsert({
      where: { centerId_roleCode: { centerId: center.id, roleCode: role.code } },
      update: {},
      create: {
        id: `crm_${center.code}_${role.code}`,
        centerId: center.id,
        roleCode: role.code,
        displayName: role.name,
        dataBoundary: ROLE_BOUNDARY[role.code] || "ENTITY",
      },
    });
  }
}

export async function createCenterRecord(
  db: PrismaClient,
  data: { id: string; code: string; name: string; brandTitle: string; brandSubtitle: string; active?: boolean },
) {
  const saved = await db.center.upsert({
    where: { code: data.code },
    update: { name: data.name, brandTitle: data.brandTitle, brandSubtitle: data.brandSubtitle, active: data.active !== false },
    create: { ...data, active: data.active !== false },
  });
  await seedRoleMaps(db, saved);
  return saved;
}

/** Ensures one default center exists. Never inserts sample centers such as south or overseas. */
export async function ensureDefaultCenterRow(db: PrismaClient, preferredCode?: string) {
  const preferred = (preferredCode || "").trim().toLowerCase();
  if (preferred) {
    const found = await db.center.findUnique({ where: { code: preferred } });
    if (found) {
      await seedRoleMaps(db, found);
      return found;
    }
  }
  const namedDefault = await db.center.findUnique({ where: { code: DEFAULT_CENTER_CODE } });
  if (namedDefault) {
    await seedRoleMaps(db, namedDefault);
    return namedDefault;
  }
  const oldest = await db.center.findFirst({ orderBy: { createdAt: "asc" } });
  if (oldest) {
    await seedRoleMaps(db, oldest);
    return oldest;
  }
  const code = preferred || DEFAULT_CENTER_CODE;
  try {
    const created = await db.center.create({
      data: {
        id: code === DEFAULT_CENTER_CODE ? DEFAULT_CENTER_ID : `center-${code}`,
        code,
        name: "默认中心",
        brandTitle: "元征合同风控",
        brandSubtitle: "",
        active: true,
      },
    });
    await seedRoleMaps(db, created);
    return created;
  } catch {
    const again = await db.center.findUnique({ where: { code } });
    if (!again) throw new Error("无法创建默认中心");
    await seedRoleMaps(db, again);
    return again;
  }
}

export async function ensureSystemConfigRows(db: PrismaClient) {
  const preferred = process.env.DEFAULT_CENTER_CODE?.trim().toLowerCase() || "";
  const center = await ensureDefaultCenterRow(db, preferred);
  const flag = await db.systemConfig.findUnique({ where: { key: MULTI_CENTER_KEY } });
  if (!flag) await db.systemConfig.create({ data: { key: MULTI_CENTER_KEY, value: "false" } });
  const code = await db.systemConfig.findUnique({ where: { key: DEFAULT_CENTER_CODE_KEY } });
  if (!code) await db.systemConfig.create({ data: { key: DEFAULT_CENTER_CODE_KEY, value: center.code } });
  return { center, multiCenterEnabled: (flag?.value ?? "false") === "true" };
}

export async function bindUnscopedEntities(db: PrismaClient) {
  const center = await ensureDefaultCenterRow(db, process.env.DEFAULT_CENTER_CODE?.trim().toLowerCase() || "");
  const bound = new Set((await db.centerOrgScope.findMany()).map((row) => row.legalEntityId).filter((id): id is string => !!id));
  const entities = await db.legalEntity.findMany();
  let created = 0;
  for (const entity of entities) {
    if (bound.has(entity.id)) continue;
    await db.centerOrgScope.create({ data: { id: `scope_default_${entity.id}`, centerId: center.id, legalEntityId: entity.id } });
    created += 1;
  }
  return created;
}

export async function backfillContractCenters(db: PrismaClient) {
  const scopes = await db.centerOrgScope.findMany();
  const contracts = await db.contract.findMany({ where: { centerId: null } });
  let updated = 0;
  for (const contract of contracts) {
    const match = scopes.find((row) => row.legalEntityId && row.legalEntityId === contract.legalEntityId)
      || scopes.find((row) => row.departmentId && row.departmentId === contract.departmentId);
    if (!match) continue;
    await db.contract.update({ where: { id: contract.id }, data: { centerId: match.centerId } });
    updated += 1;
  }
  return updated;
}

export async function backfillHomeCenters(db: PrismaClient) {
  const scopes = await db.centerOrgScope.findMany();
  const users = await db.user.findMany({ where: { homeCenterId: null } });
  let updated = 0;
  for (const user of users) {
    const match = scopes.find((row) => row.legalEntityId && row.legalEntityId === user.legalEntityId)
      || scopes.find((row) => row.departmentId && row.departmentId === user.departmentId);
    if (!match) continue;
    await db.user.update({ where: { id: user.id }, data: { homeCenterId: match.centerId } });
    updated += 1;
  }
  return updated;
}
