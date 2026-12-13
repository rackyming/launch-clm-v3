import { cellLocked, effectiveCell, readAclMatrix, type Verb } from "@/domain/acl-matrix";
import { accessLevel, assertBusinessApproval, type Actor, type ContractScope } from "@/domain/permissions";
import type { RoleCode } from "@/domain/catalog";
import type { ErrorCode } from "@/domain/errors";
import { activeCenterScope } from "./active-scope";
import { audit, rid } from "./audit";
import { boundaryFor, contractBelongsToCenter } from "./center-scope";
import { prisma } from "./db";
import { ApiError } from "./http";
import { NO_CENTER } from "./request-context";

export async function loadActor(userId: string): Promise<Actor & { name: string; title: string; email: string; homeCenterId: string | null }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active) throw new ApiError("ERR-AUTH-003", 401, "用户不存在或已停用");
  let roleCode = user.roleCode;
  if ((user.accountKind === "SUPER_ADMIN" || user.accountKind === "CENTER_ADMIN") && roleCode !== "NONE") {
    await prisma.user.update({ where: { id: user.id }, data: { roleCode: "NONE" } });
    roleCode = "NONE";
  }
  return {
    id: user.id,
    roleCode: roleCode as RoleCode,
    departmentId: user.departmentId,
    legalEntityId: user.legalEntityId,
    bodyGrantUntil: user.bodyGrantUntil,
    accountKind: user.accountKind,
    name: user.name,
    title: user.title,
    email: user.email,
    homeCenterId: user.homeCenterId,
  };
}

export async function contractScope(contractId: string): Promise<ContractScope & { status: string; ownerId: string; centerId: string | null }> {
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
    centerId: contract.centerId,
  };
}

export async function enforceContractCenter(actorId: string, contractId: string) {
  const state = await activeCenterScope();
  if (!state.enforce || !state.centerId) return state;
  if (state.centerId === NO_CENTER) {
    await audit(actorId, "CENTER_SCOPE_DENIED", "contract", contractId, "ERR-SCOPE-001 center=__no_center__");
    throw new ApiError("ERR-SCOPE-001", 403);
  }
  const contract = await prisma.contract.findUnique({ where: { id: contractId } });
  if (!contract) throw new ApiError("ERR-SCOPE-001", 404, "合同不存在");
  const allowed = await contractBelongsToCenter(contract, state.centerId);
  if (!allowed) {
    await audit(actorId, "CENTER_SCOPE_DENIED", "contract", contractId, `ERR-SCOPE-001 center=${state.centerId}`);
    throw new ApiError("ERR-SCOPE-001", 403);
  }
  if (state.accessMode === "READ") return state;
  return state;
}

export async function enforceCenterWrite(actorId: string, objectId: string) {
  const state = await activeCenterScope();
  if (state.enforce && state.accessMode === "READ") {
    await audit(actorId, "CENTER_READ_ONLY", "contract", objectId, "ERR-SCOPE-001");
    throw new ApiError("ERR-SCOPE-001", 403, "跨中心授权仅可查看");
  }
  return state;
}

export async function actorAccessOptions(roleCode: string) {
  const state = await activeCenterScope();
  const centerWide = !!(state.enforce && state.centerId && state.centerId !== NO_CENTER);
  const boundary = centerWide && state.accessMode === "MEMBER" && state.centerId ? await boundaryFor(state.centerId, roleCode) : null;
  return { boundary, centerWide, state };
}

export async function requireBody(actor: Actor, contractId: string) {
  const scope = await contractScope(contractId);
  await enforceContractCenter(actor.id, contractId);
  await enforceCenterWrite(actor.id, contractId);
  const options = await actorAccessOptions(actor.roleCode);
  const access = accessLevel(actor, scope, new Date(), options.boundary, options.centerWide);
  if (access === "NONE") throw new ApiError("ERR-SCOPE-001", 403);
  if (access !== "FULL") throw new ApiError("ERR-AUTH-003", 403, "当前角色无正文与金额读取权");
  return scope;
}

export async function requireVisible(actor: Actor, contractId: string) {
  const scope = await contractScope(contractId);
  await enforceContractCenter(actor.id, contractId);
  const options = await actorAccessOptions(actor.roleCode);
  const access = accessLevel(actor, scope, new Date(), options.boundary, options.centerWide);
  if (access === "NONE") throw new ApiError("ERR-SCOPE-001", 403);
  return { scope, access };
}

export function requireApprover(actor: Actor) {
  const result = assertBusinessApproval(actor);
  if (!result.ok) throw new ApiError(result.error.code, 403, result.error.message);
}

export async function verbGranted(actor: { roleCode: string; accountKind?: string | null }, moduleCode: string, verb: Verb) {
  const matrix = readAclMatrix(await cfg("acl.matrix", ""));
  if (cellLocked(actor.roleCode, verb)) return false;
  return effectiveCell(matrix, actor.roleCode, actor.accountKind, moduleCode)[verb];
}

/** Menu and write APIs share one matrix. cellLocked still blocks ROLE-11 / ROLE-12 review and approve. */
export async function assertVerb(userId: string, moduleCode: string, verb: Verb, code: ErrorCode = verb === "config" ? "ERR-AUTH-004" : "ERR-AUTH-003", message?: string) {
  const actor = await loadActor(userId);
  if (!(await verbGranted(actor, moduleCode, verb))) {
    await audit(actor.id, "ACCESS_DENIED", "module", moduleCode, `${code} verb=${verb}`, { result: "BLOCKED", category: "DENIED" });
    throw new ApiError(code, 403, message);
  }
  return actor;
}

export async function assertAnyVerb(userId: string, checks: { moduleCode: string; verb: Verb }[], code: ErrorCode = "ERR-AUTH-003", message?: string) {
  const actor = await loadActor(userId);
  const ok = await Promise.all(checks.map((check) => verbGranted(actor, check.moduleCode, check.verb)));
  if (!ok.some(Boolean)) {
    await audit(actor.id, "ACCESS_DENIED", "module", checks.map((check) => check.moduleCode).join(","), `${code} verbs`, { result: "BLOCKED", category: "DENIED" });
    throw new ApiError(code, 403, message);
  }
  return actor;
}

export async function moduleVerbs(userId: string, moduleCode: string) {
  const actor = await loadActor(userId);
  const matrix = readAclMatrix(await cfg("acl.matrix", ""));
  const verbs = effectiveCell(matrix, actor.roleCode, actor.accountKind, moduleCode);
  for (const verb of ["review", "approve"] as const) {
    if (cellLocked(actor.roleCode, verb)) verbs[verb] = false;
  }
  return { actor, verbs };
}

export { audit, rid };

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
