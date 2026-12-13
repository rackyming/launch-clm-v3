import {
  acceptArchive,
  addTxn,
  backtest,
  businessDecision,
  castVote,
  cleanExport,
  closeContract,
  confirmBaseline,
  confirmFields,
  confirmPlan,
  createContract,
  createImport,
  decideDiff,
  dingtalkCallback,
  disposeAlert,
  disposeRisk,
  dueDiligence,
  extractFields,
  feedbackRisk,
  finalLock,
  handover,
  heartbeat,
  markRead,
  printSeal,
  publishRule,
  signConfirm,
  registerReturn,
  registerSeal,
  reportRisk,
  reviewRule,
  rollbackImport,
  routePreview,
  runHrSync,
  saveAclMatrix,
  saveConfig,
  saveDeptMode,
  saveUiMode,
  signedReturn,
  submitContract,
  submitPackage,
  urge,
  withdrawContract,
} from "./engine";
import { contractDetail, searchContracts } from "./queries";
import { apiFail, ApiError } from "./http";
import { audit, loadActor } from "./access";
import {
  changePassword,
  listPublicCenters,
  loginWithPassword,
  logoutSession,
  publicCenterByCode,
  listEnterableCenters,
  resolveSession,
  switchCenter,
  type CookieDirective,
} from "./auth";
import {
  assignCenterRole,
  createCenterUser,
  grantCenterAccess,
  listCenterGrants,
  listCenterMembers,
  resetCenterUserPassword,
  revokeCenterAccess,
  setCenterUserStatus,
} from "./center-admin";
import { createManagedCenter, listCentersForAdmin, removeManagedCenter, updateManagedCenter } from "./center-catalog";
import { runWithCenter, type AccessMode } from "./request-context";
import { getSystemConfigForAdmin, isMultiCenterEnabled, setSystemConfig, ensureDefaultCenter } from "./system-config";

type ApiInput = {
  method: string;
  path: string;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  userId: string;
  centerId?: string | null;
  accessMode?: AccessMode;
  sessionToken?: string | null;
  rawBody?: string;
  headers?: Record<string, string>;
};

function asBool(value: unknown) {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return undefined;
}

export async function handleApi(input: ApiInput) {
  const bag: { cookie?: CookieDirective } = {};
  const multiCenter = await isMultiCenterEnabled();
  let centerId = input.centerId || null;
  if (!multiCenter) {
    const home = await ensureDefaultCenter();
    centerId = home.id;
  }
  const scope = { multiCenter, centerId };
  try {
    const data = await runWithCenter(
      {
        centerId,
        enforce: multiCenter && Boolean(centerId),
        accessMode: multiCenter ? input.accessMode || "MEMBER" : "MEMBER",
        userId: input.userId,
        ip: input.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() || null,
        userAgent: input.headers?.["user-agent"] || null,
      },
      () => dispatch(input, bag, scope),
    );
    return { status: 200, body: { ok: true as const, data }, cookie: bag.cookie };
  } catch (error) {
    return { ...apiFail(error), cookie: undefined };
  }
}

async function dispatch(input: ApiInput, bag: { cookie?: CookieDirective }, scope: { multiCenter: boolean; centerId: string | null }) {
  const path = input.path.replace(/^\/api\/v3/, "").replace(/^\//, "");
  const body = input.body || {};
  const { userId } = input;
  const requireCenter = () => {
    const id = scope.multiCenter ? input.centerId : scope.centerId;
    if (!id) throw new ApiError("ERR-SCOPE-001", 400, "未绑定中心");
    return id;
  };
  const mutating = input.method !== "GET" && input.method !== "HEAD";
  if (scope.multiCenter && mutating && input.accessMode === "READ" && !path.startsWith("auth/")) {
    await audit(userId || "anonymous", "CENTER_READ_ONLY", "center", input.centerId || "none", path);
    throw new ApiError("ERR-SCOPE-001", 403, "跨中心授权仅可查看");
  }
  if (path === "health") return { service: "yuanzheng-contract-ai", version: "3.0.0" };
  if (path === "auth/centers" && input.method === "GET") return { centers: await listPublicCenters() };
  if (path.startsWith("auth/centers/") && input.method === "GET") {
    const center = await publicCenterByCode(path.slice("auth/centers/".length));
    if (!center) throw new ApiError("ERR-SCOPE-001", 404, "中心不存在");
    return center;
  }
  if (path === "auth/login" && input.method === "POST") {
    const result = await loginWithPassword({
      account: String(body.account || ""),
      password: String(body.password || ""),
      centerCode: String(body.centerCode || ""),
    });
    bag.cookie = { op: "set", name: "yz_session", value: result.token, maxAge: 60 * 60 * 12 };
    return {
      user: result.user,
      center: result.center,
      expiresAt: result.expiresAt.toISOString(),
      userId: result.user.id,
      centerCode: result.center.code,
      accessMode: result.accessMode,
    };
  }
  if (path === "auth/logout" && input.method === "POST") {
    await logoutSession(input.sessionToken);
    bag.cookie = { op: "clear", name: "yz_session" };
    return { loggedOut: true };
  }
  if (path === "auth/switch-center" && input.method === "POST") {
    if (!input.sessionToken) throw new ApiError("ERR-AUTH-007", 401, "会话无效或已过期");
    return switchCenter(input.sessionToken, String(body.centerCode || ""));
  }
  if (path === "auth/password" && input.method === "POST") {
    await changePassword(userId, String(body.oldPassword || ""), String(body.newPassword || ""));
    bag.cookie = { op: "clear", name: "yz_session" };
    return { changed: true };
  }
  if (path === "auth/session" && input.method === "GET") {
    const session = input.sessionToken ? await resolveSession(input.sessionToken) : null;
    if (!session) throw new ApiError("ERR-AUTH-007", 401, "会话无效或已过期");
    return {
      userId: session.userId,
      accessMode: session.accessMode,
      center: { id: session.center.id, code: session.center.code, name: session.center.name, brandTitle: session.center.brandTitle, brandSubtitle: session.center.brandSubtitle },
      centers: await listEnterableCenters(session.userId),
    };
  }
  if (path === "admin/center/users" && input.method === "GET") return { users: await listCenterMembers(requireCenter(), false) };
  if (path === "admin/center/users" && input.method === "POST") {
    return createCenterUser(userId, requireCenter(), {
      name: String(body.name || ""),
      email: String(body.email || ""),
      roleCode: String(body.roleCode || ""),
      title: String(body.title || ""),
      departmentId: String(body.departmentId || ""),
      password: String(body.password || ""),
    });
  }
  if (path === "admin/center/users/role" && input.method === "POST") return assignCenterRole(userId, requireCenter(), String(body.userId || ""), String(body.roleCode || ""));
  if (path === "admin/center/users/status" && input.method === "POST") {
    const active = body.active === true || body.active === "true";
    return setCenterUserStatus(userId, requireCenter(), String(body.userId || ""), active);
  }
  if (path === "admin/center/users/password" && input.method === "POST") {
    return resetCenterUserPassword(userId, requireCenter(), String(body.userId || ""), String(body.password || ""));
  }
  if (path === "admin/center/access" && input.method === "GET") return { grants: await listCenterGrants(requireCenter()) };
  if (path === "admin/center/access" && input.method === "POST") {
    return grantCenterAccess(userId, requireCenter(), {
      email: String(body.email || ""),
      scope: String(body.scope || "READ"),
      expiresAt: body.expiresAt ? String(body.expiresAt) : undefined,
      reason: body.reason ? String(body.reason) : undefined,
    });
  }
  if (path === "admin/center/access/revoke" && input.method === "POST") return revokeCenterAccess(userId, requireCenter(), String(body.accessId || ""));
  if (path === "admin/system-config" && input.method === "GET") return getSystemConfigForAdmin(userId);
  if (path === "admin/system-config" && input.method === "POST") {
    return setSystemConfig(userId, {
      multiCenterEnabled: asBool(body.multiCenterEnabled),
      defaultCenterCode: body.defaultCenterCode ? String(body.defaultCenterCode) : undefined,
    });
  }
  if (path === "admin/centers" && input.method === "GET") return { centers: await listCentersForAdmin(userId) };
  if (path === "admin/centers" && input.method === "POST") {
    return createManagedCenter(userId, {
      code: String(body.code || ""),
      name: String(body.name || ""),
      brandTitle: body.brandTitle ? String(body.brandTitle) : undefined,
      brandSubtitle: body.brandSubtitle ? String(body.brandSubtitle) : undefined,
      active: asBool(body.active),
    });
  }
  if (path === "admin/centers/update" && input.method === "POST") {
    return updateManagedCenter(userId, {
      centerId: String(body.centerId || ""),
      code: body.code !== undefined ? String(body.code) : undefined,
      name: body.name !== undefined ? String(body.name) : undefined,
      brandTitle: body.brandTitle !== undefined ? String(body.brandTitle) : undefined,
      brandSubtitle: body.brandSubtitle !== undefined ? String(body.brandSubtitle) : undefined,
      active: asBool(body.active),
    });
  }
  if (path === "admin/centers/delete" && input.method === "POST") return removeManagedCenter(userId, String(body.centerId || ""));
  if (path === "me") return loadActor(userId);
  if (input.method === "GET" && path.startsWith("contracts/") && path !== "contracts/search" && path.split("/").length === 2) {
    const detail = await contractDetail(userId, path.split("/")[1]);
    if (!detail || ("scopeDenied" in detail && detail.scopeDenied)) throw new ApiError("ERR-SCOPE-001", 403);
    return detail;
  }
  if (path === "contracts/search") return searchContracts(userId, input.query?.q || String(body.q || ""));

  const { handleProduct } = await import("./product-routes");
  const upgraded = await handleProduct({ method: input.method, path, body, query: input.query, userId });
  if (upgraded !== undefined) return upgraded;
  const { handleJourney } = await import("./journey");
  const journey = await handleJourney({ method: input.method, path, body, query: input.query, userId });
  if (journey !== undefined) return journey;

  const parts = path.split("/");
  if (input.method === "POST" && path === "contracts") return createContract(userId, body as never);
  if (parts[0] === "contracts" && parts[2] === "extract") return extractFields(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "fields") return confirmFields(userId, parts[1], (body.fields as never) || []);
  if (parts[0] === "contracts" && parts[2] === "route-preview") return routePreview(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "submit") return submitContract(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "withdraw") return withdrawContract(userId, parts[1], String(body.reason || ""));
  if (parts[0] === "contracts" && parts[2] === "clean-export") return cleanExport(userId, parts[1], String(body.reviewerId || ""));
  if (parts[0] === "contracts" && parts[2] === "counterparty-returns" && parts[4] === "decide") return decideDiff(userId, String(body.diffId), body.decision as never, String(body.reason || ""));
  if (parts[0] === "contracts" && parts[2] === "counterparty-returns") return registerReturn(userId, parts[1], body as never);
  if (parts[0] === "contracts" && parts[2] === "final-lock") return finalLock(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "signed-returns") return signedReturn(userId, parts[1], (body.pages as never) || []);
  if (parts[0] === "contracts" && parts[2] === "performance-plan") return confirmPlan(userId, parts[1], (body.itemIds as string[]) || []);
  if (parts[0] === "contracts" && parts[2] === "close") return closeContract(userId, parts[1]);
  if (parts[0] === "contracts" && parts[2] === "sign-confirm") return signConfirm(userId, parts[1], String(body.note || ""));
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "dispose") return disposeRisk(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "feedback") return feedbackRisk(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "packages" && parts[3] === "read") return markRead(userId, parts[2], String(body.nonHitId));
  if (parts[0] === "risk" && parts[1] === "packages" && parts[3] === "submit") return submitPackage(userId, parts[2], body as never);
  if (parts[0] === "risk" && parts[1] === "reports") return reportRisk(userId, String(body.contractId), String(body.facts || ""));
  if (parts[0] === "approvals" && parts[2] === "votes") return castVote(userId, body as never);
  if (parts[0] === "approvals" && parts[2] === "business") return businessDecision(userId, String(body.taskId), body.conclusion as never, String(body.reason || ""));
  if (parts[0] === "approvals" && parts[2] === "urge") return urge(userId, String(body.taskId));
  if ((parts[0] === "approvals" || parts[0] === "contracts") && parts[2] === "read-session") {
    return heartbeat(userId, parts[1], {
      taskId: body.taskId as string,
      deltaMs: Number(body.deltaMs || 0),
      contextExpanded: !!body.contextExpanded,
      foreground: body.foreground !== false,
      viaH5: !!body.viaH5,
    });
  }
  if (path === "dingtalk/callback") {
    const { assertDingtalkCallback } = await import("./dingtalk-sign");
    await assertDingtalkCallback({
      timestamp: input.headers?.["x-yz-timestamp"],
      nonce: input.headers?.["x-yz-nonce"],
      signature: input.headers?.["x-yz-signature"],
      token: input.headers?.["x-yz-card-token"],
      cardId: String(body.cardId || ""),
      rawBody: input.rawBody || "",
    });
    return dingtalkCallback(body as never);
  }
  if (parts[0] === "dingtalk" && parts[2] === "heartbeat") {
    const { assertCardToken } = await import("./dingtalk-sign");
    await assertCardToken(parts[1], input.headers?.["x-yz-card-token"] || input.query?.token);
    const { prisma } = await import("./db");
    const card = await prisma.dingtalkCard.findUnique({ where: { id: parts[1] } });
    if (!card) throw new Error("决策卡不存在");
    return heartbeat(card.userId, card.contractId, {
      taskId: card.taskId,
      deltaMs: Number(body.deltaMs || 0),
      contextExpanded: !!body.contextExpanded,
      foreground: body.foreground !== false,
      viaH5: true,
    });
  }
  if (parts[0] === "seal" && parts[2] === "print") return printSeal(userId, parts[1], Number(body.copies || 2));
  if (parts[0] === "seal" && parts[2] === "register") return registerSeal(userId, parts[1], String(body.note || ""));
  if (parts[0] === "archives" && parts[2] === "accept") return acceptArchive(userId, parts[1], body as never);
  if (path === "finance/transactions") return addTxn(userId, body as never);
  if (path === "counterparty/due-diligence") return dueDiligence(userId, String(body.counterpartyId), body.contractId as string | undefined);
  if (parts[0] === "counterparty" && parts[2] === "dispose") return disposeAlert(userId, parts[1], body as never);
  if (parts[0] === "rules" && parts[2] === "review") return reviewRule(userId, parts[1], body.decision as never, String(body.comment || ""));
  if (parts[0] === "rules" && parts[2] === "publish") return publishRule(userId, parts[1]);
  if (parts[0] === "rules" && parts[2] === "backtest") return backtest(userId, parts[1]);
  if (path === "import/batches" && input.method === "POST") return createImport(userId, body as never);
  if (parts[0] === "import" && parts[1] === "batches" && parts[3] === "rollback") return rollbackImport(userId, parts[2], String(body.reason || ""));
  if (parts[0] === "import" && parts[1] === "items" && parts[3] === "baseline") return confirmBaseline(userId, parts[2]);
  if (path === "admin/handover") return handover(userId, body as never);
  if (path === "admin/config") return saveConfig(userId, String(body.key), String(body.value));
  if (path === "admin/hr-sync") return runHrSync(userId);
  if (path === "me/ui-mode") {
    const { saveZoom } = await import("./ui-mode");
    const out: { mode?: string; zoom?: string } = {};
    if (body.mode) out.mode = (await saveUiMode(userId, String(body.mode))).mode;
    if (body.zoom) out.zoom = (await saveZoom(userId, String(body.zoom))).zoom;
    if (!body.mode && !body.zoom) return saveUiMode(userId, "");
    return out;
  }
  if (path === "admin/acl-matrix") return saveAclMatrix(userId, body.matrix ?? body);
  if (path === "admin/dept-mode") return saveDeptMode(userId, String(body.departmentId || ""), String(body.mode || ""));
  throw new Error(`未知接口 ${path}`);
}
