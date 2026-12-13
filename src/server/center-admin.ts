import { ROLES } from "@/domain/catalog";
import { audit, rid } from "./audit";
import { activeCenterScope } from "./active-scope";
import { listManagedCenters } from "./center-catalog";
import { isOrgMember, orgBounds, publicUser } from "./center-scope";
import { prisma } from "./db";
import { ApiError } from "./http";
import { hashPassword } from "./password";
import { getSystemConfigView } from "./system-config";

const ROLE_CODES = new Set<string>(ROLES.map((role) => role.code));

function parseList(raw: string) {
  try {
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

async function assertCenterManager(actorId: string, centerId: string) {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  if (!actor?.active) throw new ApiError("ERR-AUTH-003", 401, "用户不存在或已停用");
  if (actor.accountKind === "SUPER_ADMIN") return { actor, whitelist: ROLES.map((role) => role.code), super: true };
  const scope = await prisma.centerAdminScope.findFirst({ where: { userId: actorId, centerId, active: true } });
  if (actor.accountKind !== "CENTER_ADMIN" || !scope) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "center", centerId, "ERR-SCOPE-001");
    throw new ApiError("ERR-SCOPE-001", 403, "仅本中心管理员可操作");
  }
  return { actor, whitelist: parseList(scope.roleWhitelist), super: false };
}

async function assertManagedUser(actorId: string, targetId: string, centerId: string, isSuper: boolean) {
  const target = await prisma.user.findUnique({ where: { id: targetId } });
  if (!target) throw new ApiError("ERR-AUTH-003", 404, "用户不存在");
  if (target.accountKind === "SUPER_ADMIN" && !isSuper) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "user", targetId, "ERR-SCOPE-001 super");
    throw new ApiError("ERR-SCOPE-001", 403, "不能操作超级管理员");
  }
  if ((target.accountKind === "CENTER_ADMIN" || target.accountKind === "SUPER_ADMIN") && !isSuper) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "user", targetId, "ERR-SCOPE-001 admin");
    throw new ApiError("ERR-SCOPE-001", 403, "不能操作管理员账号");
  }
  if (!(await isOrgMember(target, centerId))) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "user", targetId, `ERR-SCOPE-001 center=${centerId}`);
    throw new ApiError("ERR-SCOPE-001", 403, "用户不属于本中心");
  }
  return target;
}

export async function listCenterMembers(centerId: string, includeSuper: boolean) {
  const bounds = await orgBounds(centerId);
  const or = [];
  if (bounds.entityIds.length) or.push({ legalEntityId: { in: bounds.entityIds } });
  if (bounds.deptIds.length) or.push({ departmentId: { in: bounds.deptIds } });
  or.push({ homeCenterId: centerId });
  const users = await prisma.user.findMany({ where: { OR: or }, include: { department: true }, orderBy: { roleCode: "asc" } });
  return users.filter((user) => includeSuper || user.accountKind !== "SUPER_ADMIN").map(publicUser);
}

async function departmentInCenter(departmentId: string, centerId: string) {
  const department = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!department) return false;
  const bounds = await orgBounds(centerId);
  return bounds.deptIds.includes(department.id) || bounds.entityIds.includes(department.legalEntityId);
}

export async function createCenterUser(
  actorId: string,
  centerId: string,
  input: { name: string; email: string; roleCode: string; title: string; departmentId: string; password: string },
) {
  const mgr = await assertCenterManager(actorId, centerId);
  const roleCode = input.roleCode.trim();
  if (!ROLE_CODES.has(roleCode) || !mgr.whitelist.includes(roleCode)) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "center", centerId, `role ${roleCode}`);
    throw new ApiError("ERR-SCOPE-001", 403, "角色不在本中心可分配白名单");
  }
  if (!(await departmentInCenter(input.departmentId, centerId))) throw new ApiError("ERR-SCOPE-001", 403, "部门不属于本中心");
  if (input.password.length < 8) throw new ApiError("ERR-AUTH-003", 400, "密码至少 8 位");
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ApiError("ERR-AUTH-003", 400, "邮箱已存在");
  const department = await prisma.department.findUniqueOrThrow({ where: { id: input.departmentId } });
  const password = hashPassword(input.password);
  const id = rid("user");
  await prisma.user.create({
    data: {
      id,
      name: input.name.trim(),
      email,
      roleCode,
      title: input.title.trim() || roleCode,
      departmentId: department.id,
      legalEntityId: department.legalEntityId,
      homeCenterId: centerId,
      accountKind: "USER",
      passwordHash: password.hash,
      passwordSalt: password.salt,
    },
  });
  await audit(actorId, "CENTER_USER_CREATE", "user", id, `${email} ${roleCode}`);
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, include: { department: true } });
  return publicUser(user);
}

export async function assignCenterRole(actorId: string, centerId: string, targetId: string, roleCode: string) {
  const mgr = await assertCenterManager(actorId, centerId);
  const code = roleCode.trim();
  if (!ROLE_CODES.has(code) || !mgr.whitelist.includes(code)) {
    await audit(actorId, "CENTER_ADMIN_DENIED", "user", targetId, `role ${code}`);
    throw new ApiError("ERR-SCOPE-001", 403, "角色不在本中心可分配白名单");
  }
  await assertManagedUser(actorId, targetId, centerId, mgr.super);
  await prisma.user.update({ where: { id: targetId }, data: { roleCode: code } });
  await audit(actorId, "CENTER_ROLE_ASSIGN", "user", targetId, code);
  return { userId: targetId, roleCode: code };
}

export async function setCenterUserStatus(actorId: string, centerId: string, targetId: string, active: boolean) {
  const mgr = await assertCenterManager(actorId, centerId);
  await assertManagedUser(actorId, targetId, centerId, mgr.super);
  await prisma.user.update({
    where: { id: targetId },
    data: { active, tokenVersion: { increment: 1 } },
  });
  await prisma.session.updateMany({ where: { userId: targetId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit(actorId, active ? "CENTER_USER_ENABLE" : "CENTER_USER_DISABLE", "user", targetId, "tokenVersion++");
  return { userId: targetId, active };
}

export async function resetCenterUserPassword(actorId: string, centerId: string, targetId: string, password: string) {
  const mgr = await assertCenterManager(actorId, centerId);
  if (password.length < 8) throw new ApiError("ERR-AUTH-003", 400, "密码至少 8 位");
  await assertManagedUser(actorId, targetId, centerId, mgr.super);
  const next = hashPassword(password);
  await prisma.user.update({
    where: { id: targetId },
    data: { passwordHash: next.hash, passwordSalt: next.salt, tokenVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null },
  });
  await prisma.session.updateMany({ where: { userId: targetId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit(actorId, "CENTER_PASSWORD_RESET", "user", targetId, "tokenVersion++");
  return { userId: targetId, revoked: true };
}

export async function listCenterGrants(centerId: string) {
  const grants = await prisma.centerUserAccess.findMany({
    where: { centerId },
    include: { user: true },
    orderBy: { id: "asc" },
  });
  return grants.map((grant) => ({
    id: grant.id,
    userId: grant.userId,
    email: grant.user.email,
    name: grant.user.name,
    scope: grant.scope,
    active: grant.active,
    expiresAt: grant.expiresAt?.toISOString() ?? null,
    reason: grant.reason,
  }));
}

export async function grantCenterAccess(
  actorId: string,
  centerId: string,
  input: { email: string; scope: string; expiresAt?: string; reason?: string },
) {
  await assertCenterManager(actorId, centerId);
  const target = await prisma.user.findUnique({ where: { email: input.email.trim().toLowerCase() } });
  if (!target?.active) throw new ApiError("ERR-AUTH-003", 404, "用户不存在");
  if (target.accountKind === "SUPER_ADMIN") {
    await audit(actorId, "CENTER_ADMIN_DENIED", "user", target.id, "ERR-SCOPE-001 super grant");
    throw new ApiError("ERR-SCOPE-001", 403, "不能修改超级管理员");
  }
  const scope = input.scope === "READ" ? "READ" : "SWITCH";
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  const saved = await prisma.centerUserAccess.upsert({
    where: { userId_centerId: { userId: target.id, centerId } },
    update: { scope, active: true, grantedBy: actorId, expiresAt, reason: input.reason || null },
    create: {
      id: rid("cua"),
      userId: target.id,
      centerId,
      scope,
      active: true,
      grantedBy: actorId,
      expiresAt,
      reason: input.reason || null,
    },
  });
  await audit(actorId, "CENTER_GRANT", "center", centerId, `${target.email}:${scope}`);
  return { id: saved.id, userId: target.id, scope };
}

export async function revokeCenterAccess(actorId: string, centerId: string, accessId: string) {
  await assertCenterManager(actorId, centerId);
  const grant = await prisma.centerUserAccess.findUnique({ where: { id: accessId } });
  if (!grant || grant.centerId !== centerId) throw new ApiError("ERR-SCOPE-001", 404, "授权不存在");
  await prisma.centerUserAccess.update({ where: { id: accessId }, data: { active: false } });
  await audit(actorId, "CENTER_GRANT_REVOKE", "center", centerId, grant.userId);
  return { id: accessId, active: false };
}

export async function getCenterAdminPanel(userId: string) {
  const state = await activeCenterScope();
  const config = await getSystemConfigView();
  const actor = await prisma.user.findUnique({ where: { id: userId } });
  const canConfigure = !!actor?.active && (actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-11");
  const catalog = canConfigure ? await listManagedCenters() : [];
  const centerId = state.centerId && state.centerId !== "__no_center__" ? state.centerId : null;
  const centers = config.multiCenterEnabled
    ? await prisma.center.findMany({ where: { active: true }, orderBy: { code: "asc" }, include: { roleMaps: true, orgScopes: true } })
    : [];
  if (!centerId) {
    const users = await prisma.user.findMany({ include: { department: true }, orderBy: { roleCode: "asc" } });
    return {
      canManage: false,
      canConfigure,
      config,
      catalog,
      users: users.map(publicUser),
      grants: [],
      centers,
      current: null,
      whitelist: [] as string[],
      multiCenter: config.multiCenterEnabled,
    };
  }
  let canManage = false;
  let whitelist: string[] = [];
  if (actor?.accountKind === "SUPER_ADMIN") {
    canManage = true;
    whitelist = ROLES.map((role) => role.code);
  } else if (actor?.accountKind === "CENTER_ADMIN") {
    const admin = await prisma.centerAdminScope.findFirst({ where: { userId, centerId, active: true } });
    if (admin) {
      canManage = true;
      whitelist = parseList(admin.roleWhitelist);
    }
  }
  const users = await listCenterMembers(centerId, actor?.accountKind === "SUPER_ADMIN");
  const grants = config.multiCenterEnabled ? await listCenterGrants(centerId) : [];
  const current = await prisma.center.findUnique({ where: { id: centerId }, include: { roleMaps: true, orgScopes: true } });
  return { canManage, canConfigure, config, catalog, users, grants, centers, current, whitelist, multiCenter: config.multiCenterEnabled };
}
