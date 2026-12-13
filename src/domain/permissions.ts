import type { RoleCode } from "./catalog";
import { fail, type Result } from "./errors";

export interface Actor {
  id: string;
  roleCode: RoleCode | string;
  departmentId: string;
  legalEntityId: string;
  bodyGrantUntil?: Date | null;
  accountKind?: string | null;
}

export interface ContractScope {
  id: string;
  ownerId: string;
  departmentId: string;
  legalEntityId: string;
  assigneeIds: string[];
}

export type Access = "FULL" | "META" | "REDACTED" | "NONE";

/** Legal-entity × role × participation. ROLE-12 never receives body, attachment text, or amount without a timed grant. */
export function accessLevel(
  actor: Actor,
  contract: ContractScope,
  now = new Date(),
  boundary?: string | null,
  centerWide = false,
): Access {
  const base = rawAccessLevel(actor, contract, now, centerWide);
  return applyBoundary(base, actor, contract, boundary);
}

function rawAccessLevel(actor: Actor, contract: ContractScope, now: Date, centerWide: boolean): Access {
  const sameEntity = centerWide || actor.legalEntityId === contract.legalEntityId;
  const assigned = contract.assigneeIds.includes(actor.id) || contract.ownerId === actor.id;
  const grant = actor.bodyGrantUntil && actor.bodyGrantUntil > now;

  if (actor.accountKind === "SUPER_ADMIN") return "FULL";
  if (actor.accountKind === "CENTER_ADMIN") return sameEntity || centerWide || assigned ? "FULL" : "NONE";
  if (actor.roleCode === "ROLE-12") return grant ? "FULL" : "REDACTED";
  if (actor.roleCode === "ROLE-11") return "META";
  if (!sameEntity && !assigned) return "NONE";

  switch (actor.roleCode) {
    case "ROLE-01":
      return assigned ? "FULL" : "NONE";
    case "ROLE-02":
      return actor.departmentId === contract.departmentId || assigned ? "FULL" : "NONE";
    case "ROLE-03":
    case "ROLE-06":
    case "ROLE-07":
    case "ROLE-08":
      return assigned ? "FULL" : "NONE";
    case "ROLE-04":
    case "ROLE-05":
    case "ROLE-09":
    case "ROLE-10":
      return sameEntity ? "FULL" : "NONE";
    default:
      return "NONE";
  }
}

function applyBoundary(base: Access, actor: Actor, contract: ContractScope, boundary?: string | null): Access {
  if (!boundary || base === "NONE" || base === "META" || base === "REDACTED") return base;
  const assigned = contract.assigneeIds.includes(actor.id) || contract.ownerId === actor.id;
  if ((boundary === "SELF" || boundary === "ASSIGNED") && !assigned) return "NONE";
  if (boundary === "DEPARTMENT" && actor.departmentId !== contract.departmentId && !assigned) return "NONE";
  return base;
}

export function assertBody(actor: Actor, contract: ContractScope): Result<{ access: Access }> {
  const access = accessLevel(actor, contract);
  if (access === "NONE") return fail("ERR-SCOPE-001");
  if (access === "REDACTED" || access === "META") return fail("ERR-AUTH-003", "当前角色无正文与金额读取权");
  return { ok: true, data: { access } };
}

export function assertBusinessApproval(actor: Actor): Result<true> {
  if (actor.accountKind === "SUPER_ADMIN" || actor.accountKind === "CENTER_ADMIN") return fail("ERR-AUTH-004");
  if (actor.roleCode === "NONE" || actor.roleCode === "ROLE-11" || actor.roleCode === "ROLE-12") return fail("ERR-AUTH-004");
  return { ok: true, data: true };
}

export function assertNotSelfFinal(actorId: string, ownerId: string, action: "FINAL" | "SEAL") {
  if (actorId === ownerId && (action === "FINAL" || action === "SEAL")) {
    return fail("ERR-AUTH-003", "本人发起的申请不得由本人完成最终审批或用印核验");
  }
  return { ok: true as const, data: true };
}

export function redactContract<T extends { bodyText?: string; approvalAmount?: number | null; originalAmount?: number | null; estimatedCap?: number | null }>(
  access: Access,
  contract: T,
): T {
  if (access === "FULL") return contract;
  return {
    ...contract,
    bodyText: access === "NONE" ? "" : "【无正文权】",
    approvalAmount: null,
    originalAmount: null,
    estimatedCap: null,
  };
}
