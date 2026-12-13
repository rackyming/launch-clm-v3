import { createHash, randomBytes } from "node:crypto";
import { audit, rid } from "./audit";
import { accessModeOf, publicCenter, publicUser, userCanEnterCenter, type CenterEntry } from "./center-scope";
import { prisma } from "./db";
import { ApiError } from "./http";
import { DUMMY_HASH, DUMMY_SALT, LOCK_MS, MAX_LOGIN_FAILURES, SESSION_TTL_MS, hashPassword, verifyPassword } from "./password";
import { ensureDefaultCenter, isMultiCenterEnabled } from "./system-config";

export type CookieDirective = { op: "set"; name: string; value: string; maxAge: number } | { op: "clear"; name: string };

export function authMode(): "demo" | "production" {
  return process.env.AUTH_MODE === "demo" ? "demo" : "production";
}

export function sessionCookieBase() {
  const secure = process.env.COOKIE_SECURE === "0" ? false : process.env.NODE_ENV === "production";
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeAccount(account: string) {
  return account.trim().toLowerCase();
}

async function registerFailure(user: { id: string; failedLoginCount: number; lockedUntil: Date | null }) {
  const expired = user.lockedUntil && user.lockedUntil.getTime() <= Date.now();
  const count = (expired ? 0 : user.failedLoginCount) + 1;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginCount: count,
      lockedUntil: count >= MAX_LOGIN_FAILURES ? new Date(Date.now() + LOCK_MS) : null,
    },
  });
}

export async function loginWithPassword(input: { account: string; password: string; centerCode?: string }) {
  const multi = await isMultiCenterEnabled();
  const center = multi
    ? await prisma.center.findUnique({ where: { code: (input.centerCode || "").trim().toLowerCase() } })
    : await ensureDefaultCenter();
  if (!center?.active) throw new ApiError("ERR-SCOPE-001", 403, "中心不存在或已停用");
  const user = await prisma.user.findUnique({ where: { email: normalizeAccount(input.account) } });
  if (user?.active && user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await audit(user.id, "LOGIN_LOCKED", "center", center.id, "ERR-AUTH-006");
    throw new ApiError("ERR-AUTH-006", 423, "账号已锁定，请 15 分钟后再试");
  }
  const salt = user?.passwordSalt || DUMMY_SALT;
  const hash = user?.passwordHash || DUMMY_HASH;
  const matched = verifyPassword(input.password, salt, hash);
  if (!user?.active || !matched) {
    if (user?.active) await registerFailure(user);
    await audit(user?.id || "anonymous", "LOGIN_FAILED", "center", center.id, "ERR-AUTH-003");
    throw new ApiError("ERR-AUTH-003", 401, "账号或密码错误");
  }
  let entry: CenterEntry | null = null;
  if (multi) {
    entry = await userCanEnterCenter(user.id, center.id);
    if (!entry) {
      await audit(user.id, "LOGIN_DENIED_CENTER", "center", center.id, "ERR-SCOPE-001");
      throw new ApiError("ERR-SCOPE-001", 403, "无权登录该中心");
    }
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({
    data: {
      id: rid("ses"),
      userId: user.id,
      centerId: center.id,
      tokenHash: sha256(token),
      tokenVersion: user.tokenVersion,
      expiresAt,
    },
  });
  await audit(user.id, "LOGIN_OK", "center", center.id, center.code);
  return {
    token,
    expiresAt,
    accessMode: entry ? accessModeOf(entry) : "MEMBER",
    user: publicUser(user),
    center: publicCenter(center),
  };
}

export async function resolveSession(token: string | null | undefined) {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true, center: true },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
  if (!session.user.active || session.user.tokenVersion !== session.tokenVersion) return null;
  if (!(await isMultiCenterEnabled())) {
    const home = await ensureDefaultCenter();
    if (!home.active) return null;
    if (session.centerId !== home.id) {
      await prisma.session.update({ where: { id: session.id }, data: { centerId: home.id } });
    }
    return {
      sessionId: session.id,
      userId: session.userId,
      centerId: home.id,
      accessMode: "MEMBER" as const,
      expiresAt: session.expiresAt,
      user: session.user,
      center: home,
    };
  }
  if (!session.center.active) return null;
  const entry = await userCanEnterCenter(session.userId, session.centerId);
  if (!entry) return null;
  return {
    sessionId: session.id,
    userId: session.userId,
    centerId: session.centerId,
    accessMode: accessModeOf(entry),
    expiresAt: session.expiresAt,
    user: session.user,
    center: session.center,
  };
}

export async function logoutSession(token: string | null | undefined) {
  if (!token) return;
  const current = await prisma.session.findUnique({ where: { tokenHash: sha256(token) } });
  await prisma.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  if (current) await audit(current.userId, "LOGOUT", "session", current.id, "revoked");
}

export async function switchCenter(token: string, centerCode: string) {
  const current = await resolveSession(token);
  if (!current) throw new ApiError("ERR-AUTH-007", 401, "会话无效或已过期");
  if (!(await isMultiCenterEnabled())) {
    const home = await ensureDefaultCenter();
    return { center: publicCenter(home), accessMode: "MEMBER" as const };
  }
  const center = await prisma.center.findUnique({ where: { code: centerCode.trim().toLowerCase() } });
  if (!center?.active) throw new ApiError("ERR-SCOPE-001", 403, "中心不存在或已停用");
  const entry = await userCanEnterCenter(current.userId, center.id);
  if (!entry) {
    await audit(current.userId, "CENTER_SWITCH_DENIED", "center", center.id, "ERR-SCOPE-001");
    throw new ApiError("ERR-SCOPE-001", 403, "无权进入该中心");
  }
  await prisma.session.update({ where: { id: current.sessionId }, data: { centerId: center.id } });
  await audit(current.userId, "CENTER_SWITCH", "center", center.id, `${current.center.code}->${center.code}`);
  return { center: publicCenter(center), accessMode: accessModeOf(entry) };
}

export async function switchCenterDemo(userId: string, centerCode: string) {
  if (!(await isMultiCenterEnabled())) {
    const home = await ensureDefaultCenter();
    return { center: publicCenter(home), accessMode: "MEMBER" as const };
  }
  const center = await prisma.center.findUnique({ where: { code: centerCode.trim().toLowerCase() } });
  if (!center?.active) throw new ApiError("ERR-SCOPE-001", 403, "中心不存在或已停用");
  const entry = await userCanEnterCenter(userId, center.id);
  if (!entry) {
    await audit(userId, "CENTER_SWITCH_DENIED", "center", center.id, "ERR-SCOPE-001");
    throw new ApiError("ERR-SCOPE-001", 403, "无权进入该中心");
  }
  await audit(userId, "CENTER_SWITCH", "center", center.id, center.code);
  return { center: publicCenter(center), accessMode: accessModeOf(entry) };
}

export async function changePassword(userId: string, oldPassword: string, newPassword: string) {
  if (newPassword.length < 8) throw new ApiError("ERR-AUTH-003", 400, "新密码至少 8 位");
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.active) throw new ApiError("ERR-AUTH-003", 401, "用户不存在或已停用");
  if (!verifyPassword(oldPassword, user.passwordSalt, user.passwordHash)) throw new ApiError("ERR-AUTH-003", 401, "原密码错误");
  const next = hashPassword(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: next.hash, passwordSalt: next.salt, tokenVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null },
  });
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit(userId, "PASSWORD_CHANGE", "user", userId, "tokenVersion++");
}

export async function listEnterableCenters(userId: string) {
  if (!(await isMultiCenterEnabled())) {
    const home = await ensureDefaultCenter();
    return [{ ...publicCenter(home), accessMode: "MEMBER" as const }];
  }
  const centers = await prisma.center.findMany({ where: { active: true }, orderBy: { code: "asc" } });
  const allowed = [];
  for (const center of centers) {
    const entry = await userCanEnterCenter(userId, center.id);
    if (!entry) continue;
    allowed.push({ ...publicCenter(center), accessMode: accessModeOf(entry) });
  }
  return allowed;
}

export async function listPublicCenters() {
  if (!(await isMultiCenterEnabled())) return [];
  await ensureDefaultCenter();
  const centers = await prisma.center.findMany({ where: { active: true }, orderBy: { code: "asc" } });
  return centers.map(publicCenter);
}

export async function publicCenterByCode(code: string) {
  if (!(await isMultiCenterEnabled())) return null;
  const center = await prisma.center.findUnique({ where: { code: code.trim().toLowerCase() } });
  if (!center?.active) return null;
  return publicCenter(center);
}

export async function resolveCenterLogin(centerCode: string) {
  if (!(await isMultiCenterEnabled())) return { kind: "single" as const };
  const center = await prisma.center.findUnique({ where: { code: centerCode.trim().toLowerCase() } });
  if (!center?.active) return { kind: "missing" as const };
  return { kind: "ready" as const, center: publicCenter(center) };
}
