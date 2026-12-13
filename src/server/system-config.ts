import { audit } from "./audit";
import {
  DEFAULT_CENTER_CODE,
  DEFAULT_CENTER_CODE_KEY,
  MULTI_CENTER_KEY,
  ensureDefaultCenterRow,
} from "./center-provision";
import { prisma } from "./db";
import { ApiError } from "./http";

export function readEnvMultiCenter(): boolean | null {
  const raw = process.env.MULTI_CENTER_ENABLED;
  if (raw == null || raw.trim() === "") return null;
  const value = raw.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

export function readEnvDefaultCenterCode() {
  return process.env.DEFAULT_CENTER_CODE?.trim().toLowerCase() || "";
}

function storedFlag(value: string | undefined) {
  return value === "true" || value === "1";
}

export async function isMultiCenterEnabled() {
  const env = readEnvMultiCenter();
  if (env !== null) return env;
  const row = await prisma.systemConfig.findUnique({ where: { key: MULTI_CENTER_KEY } });
  if (!row) return false;
  return storedFlag(row.value);
}

export async function ensureDefaultCenter() {
  const envCode = readEnvDefaultCenterCode();
  const stored = await prisma.systemConfig.findUnique({ where: { key: DEFAULT_CENTER_CODE_KEY } });
  const preferred = envCode || stored?.value?.trim().toLowerCase() || DEFAULT_CENTER_CODE;
  const center = await ensureDefaultCenterRow(prisma, preferred);
  if (!stored) {
    await prisma.systemConfig.create({ data: { key: DEFAULT_CENTER_CODE_KEY, value: center.code } }).catch(async () => {
      await prisma.systemConfig.update({ where: { key: DEFAULT_CENTER_CODE_KEY }, data: { value: center.code } }).catch(() => undefined);
    });
  }
  const flag = await prisma.systemConfig.findUnique({ where: { key: MULTI_CENTER_KEY } });
  if (!flag) {
    await prisma.systemConfig.create({ data: { key: MULTI_CENTER_KEY, value: "false" } }).catch(() => undefined);
  }
  return center;
}

export async function getSystemConfigView() {
  const env = readEnvMultiCenter();
  const stored = await prisma.systemConfig.findUnique({ where: { key: MULTI_CENTER_KEY } });
  const storedMultiCenterEnabled = stored ? storedFlag(stored.value) : false;
  const center = await ensureDefaultCenter();
  return {
    multiCenterEnabled: env === null ? storedMultiCenterEnabled : env,
    storedMultiCenterEnabled,
    envOverride: env !== null,
    defaultCenterCode: center.code,
    defaultCenterId: center.id,
  };
}

export async function assertSystemAdmin(actorId: string) {
  const actor = await prisma.user.findUnique({ where: { id: actorId } });
  if (!actor?.active) throw new ApiError("ERR-AUTH-003", 401, "用户不存在或已停用");
  if (actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-11") return actor;
  await audit(actorId || "anonymous", "SYSTEM_CONFIG_DENIED", "system", "config", "ERR-AUTH-003");
  throw new ApiError("ERR-AUTH-003", 403, "仅管理员或配置管理员可操作系统配置");
}

export async function getSystemConfigForAdmin(actorId: string) {
  await assertSystemAdmin(actorId);
  return getSystemConfigView();
}

export async function setSystemConfig(
  actorId: string,
  input: { multiCenterEnabled?: boolean; defaultCenterCode?: string },
) {
  await assertSystemAdmin(actorId);
  if (typeof input.multiCenterEnabled === "boolean") {
    const value = input.multiCenterEnabled ? "true" : "false";
    await prisma.systemConfig.upsert({
      where: { key: MULTI_CENTER_KEY },
      update: { value },
      create: { key: MULTI_CENTER_KEY, value },
    });
    await audit(actorId, "SYSTEM_CONFIG_UPDATE", "system", MULTI_CENTER_KEY, value);
  }
  if (input.defaultCenterCode) {
    const code = input.defaultCenterCode.trim().toLowerCase();
    const center = await prisma.center.findUnique({ where: { code } });
    if (!center?.active) throw new ApiError("ERR-SCOPE-001", 400, "默认中心不存在或已停用");
    await prisma.systemConfig.upsert({
      where: { key: DEFAULT_CENTER_CODE_KEY },
      update: { value: code },
      create: { key: DEFAULT_CENTER_CODE_KEY, value: code },
    });
    await audit(actorId, "SYSTEM_CONFIG_UPDATE", "system", DEFAULT_CENTER_CODE_KEY, code);
  }
  return getSystemConfigView();
}
