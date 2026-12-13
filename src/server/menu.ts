import { effectiveCell, readAclMatrix, type AclCell } from "@/domain/acl-matrix";
import { NAV_GROUPS, TOP_TABS, MODULE_COUNT } from "@/domain/menu-model";
import { audit, cfg, loadActor } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";

const DEFAULT_PANORAMA = "ROLE-04,ROLE-06,ROLE-10";
const DEFAULT_HOME = "ROLE-06,ROLE-10";

export async function panoramaRoleSet() {
  const raw = await cfg("dashboard.panorama.roles", DEFAULT_PANORAMA);
  return new Set(raw.split(",").map((item) => item.trim()).filter(Boolean));
}

export function canOpenPanorama(roleCode: string, accountKind: string | null | undefined, roles: Set<string>) {
  if (accountKind === "SUPER_ADMIN" || accountKind === "CENTER_ADMIN") return true;
  return roles.has(roleCode);
}

export async function panoramaHomeSet() {
  const raw = await cfg("dashboard.panorama.home", DEFAULT_HOME);
  return new Set(raw.split(",").map((item) => item.trim()).filter(Boolean));
}

export function homeFor(roleCode: string, accountKind: string | null | undefined, homeRoles: Set<string>) {
  if (accountKind === "SUPER_ADMIN" || accountKind === "CENTER_ADMIN") return "panorama" as const;
  if (homeRoles.has(roleCode)) return "panorama" as const;
  return "workbench" as const;
}

export async function loadMenu(userId: string) {
  const actor = await loadActor(userId);
  const matrix = readAclMatrix(await cfg("acl.matrix", ""));
  const [roles, homeRoles] = await Promise.all([panoramaRoleSet(), panoramaHomeSet()]);
  const modules = NAV_GROUPS.flatMap((group) =>
    group.items
      .map((item) => {
        const verbs = effectiveCell(matrix, actor.roleCode, actor.accountKind, item.code);
        return verbs.read ? { ...item, group: group.title, verbs, badge: 0 } : null;
      })
      .filter((item): item is { id: string; code: string; label: string; group: string; verbs: AclCell; badge: number } => !!item),
  );
  const pending = await prisma.approvalTask.count({ where: { assigneeId: actor.id, status: "PENDING" } });
  for (const item of modules) {
    if (item.code === "M-01" || item.code === "M-04" || item.code === "M-05") item.badge = pending;
  }
  const visible = new Set(modules.map((item) => item.code));
  const groups = NAV_GROUPS.map((group) => ({
    title: group.title,
    items: group.items.filter((item) => visible.has(item.code)).map((item) => modules.find((row) => row.code === item.code)!),
  })).filter((group) => group.items.length);
  const tabs = TOP_TABS.flatMap((tab) => {
    const group = groups.find((item) => item.title === tab.group);
    if (!group) return [];
    const preferred = group.items.find((item) => item.id === tab.prefer) || group.items[0];
    return [{ id: preferred.id, label: tab.label, code: preferred.code }];
  });
  return {
    accountKind: actor.accountKind || "USER",
    roleCode: actor.roleCode,
    name: actor.name,
    title: actor.title,
    home: homeFor(actor.roleCode, actor.accountKind, homeRoles),
    panorama: canOpenPanorama(actor.roleCode, actor.accountKind, roles),
    modules,
    groups,
    tabs,
    version: Number(await cfg("acl.matrix.version", "0")) || 0,
    visibleCount: modules.length,
    total: MODULE_COUNT,
    hiddenCount: MODULE_COUNT - modules.length,
  };
}

export async function assertModuleRead(userId: string, moduleCode: string, objectId: string) {
  const menu = await loadMenu(userId);
  const allowed = menu.modules.some((item) => item.code === moduleCode);
  if (!allowed) {
    await audit(userId, "ACCESS_DENIED", "route", objectId, `ERR-AUTH-003 role=${menu.roleCode} module=${moduleCode} verb=read`, {
      result: "BLOCKED",
      category: "DENIED",
    });
    throw new ApiError("ERR-AUTH-003", 403, "无权访问该模块");
  }
  return menu;
}
