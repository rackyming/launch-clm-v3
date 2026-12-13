import { audit, rid } from "./audit";
import { seedRoleMaps } from "./center-provision";
import { publicCenter } from "./center-scope";
import { prisma } from "./db";
import { ApiError } from "./http";
import { assertSystemAdmin, ensureDefaultCenter, readEnvDefaultCenterCode } from "./system-config";

export function normalizeCenterCode(raw: string) {
  return raw.trim().toLowerCase();
}

export function assertCenterCode(code: string) {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(code)) {
    throw new ApiError("ERR-SCOPE-001", 400, "中心标识需以小写字母开头，仅含小写字母、数字和连字符");
  }
}

async function countsFor(centerId: string) {
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    include: { _count: { select: { contracts: true, homeUsers: true, sessions: true, accesses: true, adminScopes: true } } },
  });
  if (!center) return null;
  const linked = center._count.contracts + center._count.homeUsers + center._count.sessions + center._count.accesses + center._count.adminScopes;
  return { center, linked };
}

export async function listManagedCenters() {
  const home = await ensureDefaultCenter();
  const centers = await prisma.center.findMany({
    orderBy: { code: "asc" },
    include: { _count: { select: { contracts: true, homeUsers: true, sessions: true, accesses: true, adminScopes: true } } },
  });
  return centers.map((center) => ({
    ...publicCenter(center),
    active: center.active,
    isDefault: center.id === home.id,
    contracts: center._count.contracts,
    homeUsers: center._count.homeUsers,
    sessions: center._count.sessions,
    accesses: center._count.accesses,
    adminScopes: center._count.adminScopes,
  }));
}

export async function listCentersForAdmin(actorId: string) {
  await assertSystemAdmin(actorId);
  return listManagedCenters();
}

export async function createManagedCenter(
  actorId: string,
  input: { code: string; name: string; brandTitle?: string; brandSubtitle?: string; active?: boolean },
) {
  await assertSystemAdmin(actorId);
  const code = normalizeCenterCode(input.code);
  assertCenterCode(code);
  const name = input.name.trim();
  if (!name) throw new ApiError("ERR-SCOPE-001", 400, "中心名称不能为空");
  const existing = await prisma.center.findUnique({ where: { code } });
  if (existing) throw new ApiError("ERR-SCOPE-001", 400, "中心标识已存在");
  const center = await prisma.center.create({
    data: {
      id: rid("center"),
      code,
      name,
      brandTitle: (input.brandTitle || name).trim(),
      brandSubtitle: (input.brandSubtitle || "").trim(),
      active: input.active !== false,
    },
  });
  await seedRoleMaps(prisma, center);
  await audit(actorId, "CENTER_CREATE", "center", center.id, code);
  const [row] = (await listManagedCenters()).filter((item) => item.id === center.id);
  return row;
}

export async function updateManagedCenter(
  actorId: string,
  input: { centerId: string; code?: string; name?: string; brandTitle?: string; brandSubtitle?: string; active?: boolean },
) {
  await assertSystemAdmin(actorId);
  const current = await prisma.center.findUnique({ where: { id: input.centerId } });
  if (!current) throw new ApiError("ERR-SCOPE-001", 404, "中心不存在");
  const home = await ensureDefaultCenter();
  const isDefault = current.id === home.id;
  if (isDefault && input.active === false) throw new ApiError("ERR-SCOPE-001", 403, "默认中心不可删除或停用");
  let nextCode = current.code;
  if (input.code !== undefined) {
    nextCode = normalizeCenterCode(input.code);
    assertCenterCode(nextCode);
    if (nextCode !== current.code) {
      if (isDefault && readEnvDefaultCenterCode()) {
        throw new ApiError("ERR-SCOPE-001", 400, "默认中心标识由环境变量 DEFAULT_CENTER_CODE 固定");
      }
      const clash = await prisma.center.findUnique({ where: { code: nextCode } });
      if (clash) throw new ApiError("ERR-SCOPE-001", 400, "中心标识已存在");
    }
  }
  const name = input.name !== undefined ? input.name.trim() : current.name;
  if (!name) throw new ApiError("ERR-SCOPE-001", 400, "中心名称不能为空");
  const saved = await prisma.center.update({
    where: { id: current.id },
    data: {
      code: nextCode,
      name,
      brandTitle: input.brandTitle !== undefined ? input.brandTitle.trim() || name : current.brandTitle,
      brandSubtitle: input.brandSubtitle !== undefined ? input.brandSubtitle.trim() : current.brandSubtitle,
      active: input.active === undefined ? current.active : input.active,
    },
  });
  if (isDefault && nextCode !== current.code) {
    await prisma.systemConfig.upsert({
      where: { key: "default_center_code" },
      update: { value: nextCode },
      create: { key: "default_center_code", value: nextCode },
    });
  }
  await audit(actorId, "CENTER_UPDATE", "center", saved.id, `${current.code}->${saved.code}`);
  const [row] = (await listManagedCenters()).filter((item) => item.id === saved.id);
  return row;
}

export async function removeManagedCenter(actorId: string, centerId: string) {
  await assertSystemAdmin(actorId);
  const loaded = await countsFor(centerId);
  if (!loaded) throw new ApiError("ERR-SCOPE-001", 404, "中心不存在");
  const home = await ensureDefaultCenter();
  if (loaded.center.id === home.id) throw new ApiError("ERR-SCOPE-001", 403, "默认中心不可删除或停用");
  if (loaded.linked > 0) {
    await prisma.center.update({ where: { id: centerId }, data: { active: false } });
    await audit(actorId, "CENTER_DEACTIVATE", "center", centerId, loaded.center.code);
    return { id: centerId, deleted: false, deactivated: true };
  }
  await prisma.$transaction([
    prisma.centerOrgScope.deleteMany({ where: { centerId } }),
    prisma.centerRoleMap.deleteMany({ where: { centerId } }),
    prisma.centerUserAccess.deleteMany({ where: { centerId } }),
    prisma.centerAdminScope.deleteMany({ where: { centerId } }),
    prisma.center.delete({ where: { id: centerId } }),
  ]);
  await audit(actorId, "CENTER_DELETE", "center", centerId, loaded.center.code);
  return { id: centerId, deleted: true, deactivated: false };
}
