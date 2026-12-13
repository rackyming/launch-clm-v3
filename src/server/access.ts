import { accessLevel, assertBody, assertBusinessApproval, type Actor, type ContractScope } from "@/domain/permissions";
import type { RoleCode } from "@/domain/catalog";
import { prisma } from "./db";
import { ApiError } from "./http";

export async function loadActor(userId: string): Promise<Actor & { name: string; title: string; email: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active) throw new ApiError("ERR-AUTH-003", 401, "用户不存在或已停用");
  return {
    id: user.id,
    roleCode: user.roleCode as RoleCode,
    departmentId: user.departmentId,
    legalEntityId: user.legalEntityId,
    bodyGrantUntil: user.bodyGrantUntil,
    name: user.name,
    title: user.title,
    email: user.email,
  };
}

export async function contractScope(contractId: string): Promise<ContractScope & { status: string; ownerId: string }> {
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: { tasks: { select: { assigneeId: true } } },
  });
  if (!contract) throw new ApiError("ERR-SCOPE-001", 404, "合同不存在");
  return {
    id: contract.id,
    ownerId: contract.ownerId,
    departmentId: contract.departmentId,
    legalEntityId: contract.legalEntityId,
    assigneeIds: [...new Set([contract.ownerId, ...contract.tasks.map((t) => t.assigneeId)])],
    status: contract.status,
  };
}

export async function requireBody(actor: Actor, contractId: string) {
  const scope = await contractScope(contractId);
  const result = assertBody(actor, scope);
  if (!result.ok) throw new ApiError(result.error.code, 403, result.error.message);
  return scope;
}

export async function requireVisible(actor: Actor, contractId: string) {
  const scope = await contractScope(contractId);
  const access = accessLevel(actor, scope);
  if (access === "NONE") throw new ApiError("ERR-SCOPE-001", 403);
  return { scope, access };
}

export function requireApprover(actor: Actor) {
  const result = assertBusinessApproval(actor);
  if (!result.ok) throw new ApiError(result.error.code, 403, result.error.message);
}

export async function audit(actorId: string, action: string, objectType: string, objectId: string, detail: string) {
  await prisma.auditEvent.create({
    data: { id: rid("aud"), actorId, action, objectType, objectId, detail },
  });
}

export function rid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export async function cfg(key: string, fallback = "") {
  const row = await prisma.integrationConfig.findUnique({ where: { key } });
  return row?.value ?? fallback;
}

export async function setCfg(key: string, value: string) {
  await prisma.integrationConfig.upsert({
    where: { key },
    update: { value },
    create: { id: `cfg_${key}`, key, value },
  });
}
