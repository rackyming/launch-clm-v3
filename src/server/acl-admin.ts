import { ACL_VERBS, cellLocked, defaultAclMatrix, readAclMatrix, sanitizeAclMatrix, visibleModuleCodes, type AclMatrix } from "@/domain/acl-matrix";
import { audit, cfg, loadActor, setCfg } from "./access";
import { ApiError } from "./http";

const VERSION_KEY = "acl.matrix.version";

export async function aclVersion() {
  const raw = await cfg(VERSION_KEY, "0");
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

export async function getAclState() {
  const matrix = readAclMatrix(await cfg("acl.matrix", ""));
  const version = await aclVersion();
  const locked = ["ROLE-11", "ROLE-12"].flatMap((role) =>
    ACL_VERBS.filter((verb) => cellLocked(role, verb.key)).map((verb) => `${role}:${verb.key}`),
  );
  return { matrix, version, locked };
}

export function previewVisible(roleCode: string, matrix: unknown) {
  const clean = sanitizeAclMatrix(matrix);
  return { visibleModules: visibleModuleCodes(clean, roleCode, roleCode === "SUPER_ADMIN" || roleCode === "CENTER_ADMIN" ? roleCode : "USER") };
}

export async function saveAclMatrixGoverned(userId: string, input: { matrix: unknown; reason?: string; baseVersion?: number }) {
  const actor = await loadActor(userId);
  const allowed = actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-11";
  if (!allowed) throw new ApiError("ERR-AUTH-004", 403);
  const reason = (input.reason || "").trim();
  if (reason.length < 5 || reason.length > 200) throw new ApiError("ERR-AUTH-003", 422, "变更原因需 5–200 字");
  const current = await aclVersion();
  if (input.baseVersion == null || Number(input.baseVersion) !== current) {
    throw new ApiError("ERR-VERSION-001", 409, "权限矩阵已被他人更新，请刷新后重做");
  }
  const before = readAclMatrix(await cfg("acl.matrix", ""));
  const clean = sanitizeAclMatrix(input.matrix);
  if (!clean.SUPER_ADMIN?.["M-21"]?.config || !clean.SUPER_ADMIN?.["M-21"]?.read) {
    throw new ApiError("ERR-MATRIX-001", 422, "不得取消超级管理员的 M-21 配置权");
  }
  const lockedCorrected = lockedDrift(input.matrix, clean);
  await setCfg("acl.matrix", JSON.stringify(clean));
  const version = current + 1;
  await setCfg(VERSION_KEY, String(version));
  await audit(actor.id, "acl.matrix", "config", "acl.matrix", reason, {
    reason,
    before,
    after: clean,
    result: "SUCCESS",
    category: "PERMISSION",
  });
  if (lockedCorrected) {
    await audit(actor.id, "acl.matrix", "config", "acl.matrix", "锁定格被篡改，已静默纠正", {
      reason: "ROLE-11/12 审批列锁定",
      before: { lockedCorrected },
      after: { review: false, approve: false },
    });
  }
  return { matrix: clean, version };
}

function lockedDrift(input: unknown, clean: AclMatrix) {
  if (!input || typeof input !== "object") return false;
  const source = input as AclMatrix;
  for (const role of ["ROLE-11", "ROLE-12"]) {
    const modules = source[role];
    if (!modules) continue;
    for (const code of Object.keys(modules)) {
      const cell = modules[code];
      if (!cell) continue;
      if ((cell.review || cell.approve) && clean[role]?.[code] && !clean[role][code].review && !clean[role][code].approve) return true;
    }
  }
  return false;
}

export { defaultAclMatrix };
