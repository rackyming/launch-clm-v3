import { TEMPLATES, missingInitiateFields, usesInitiateSchema } from "@/domain/initiate-fields";
import { planRoute } from "@/domain/route";
import { audit, loadActor } from "./access";
import { getAclState, previewVisible, saveAclMatrixGoverned } from "./acl-admin";
import { exportAuditLogs, auditLogDetail, queryAuditLogs } from "./audit-query";
import { filterWorkbench, panoramaContracts, panoramaDomains, panoramaExecutive, transferTasks, workbenchBoard, type BoardQuery } from "./boards";
import { loadMenu } from "./menu";
import { prisma } from "./db";
import { rid } from "./audit";
import { ApiError } from "./http";
import { applyAmountBands, listRoutes, listRules, publishedAmountBands, reviewRoutes, saveRouteDraft, saveRule, submitRouteReview, submitRuleReview, toggleRule } from "./rules-admin";

type Input = {
  method: string;
  path: string;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  userId: string;
};

function q(input: Input): BoardQuery {
  return input.query || {};
}

export async function handleProduct(input: Input): Promise<unknown | undefined> {
  const { path, method, userId, body = {} } = input;
  if (path === "me/menu" && method === "GET") {
    const menu = await loadMenu(userId);
    return {
      accountKind: menu.accountKind,
      roleCode: menu.roleCode,
      home: menu.home,
      panorama: menu.panorama,
      modules: menu.modules.map((item) => ({ code: item.code, name: item.label, group: item.group, verbs: item.verbs, badge: item.badge })),
      version: menu.version,
      visibleCount: menu.visibleCount,
      total: menu.total,
    };
  }
  if (path === "workbench/summary" && method === "GET") return workbenchBoard(userId, q(input));
  if (path === "workbench/role" && method === "GET") {
    const board = await workbenchBoard(userId, q(input));
    return board.desk;
  }
  if (path === "workbench/tasks" && method === "GET") {
    const board = await workbenchBoard(userId, q(input));
    const items = filterWorkbench(board.items, q(input));
    const pageSize = Math.min(100, Math.max(1, Number(input.query?.pageSize) || 20));
    const page = Math.max(1, Number(input.query?.page) || 1);
    return { total: items.length, overdue: items.filter((item) => item.sla.state === "overdue" || item.sla.state === "severe").length, dueToday: items.filter((item) => item.sla.state === "warn").length, items: items.slice((page - 1) * pageSize, page * pageSize), dataVersion: board.dataVersion, page, pageSize };
  }
  if (path === "workbench/tasks/export" && method === "GET") {
    const board = await workbenchBoard(userId, q(input));
    const items = filterWorkbench(board.items, q(input)).slice(0, 5000);
    await audit(userId, "workbench.export", "workbench", "tasks", `rows=${items.length}`);
    const header = ["contractNo", "title", "stage", "dept", "user", "dwellDays", "risk", "sla", "hits"];
    const lines = items.map((item) => [item.contractNo, item.title, item.stageName, item.fromDept, item.fromUser, item.dwellDays, item.risk, item.sla.state, item.aiHits.join(";")]);
    const csv = [header, ...lines].map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    return { attachment: true, filename: "workbench.csv", contentType: "text/csv; charset=utf-8", body: `\uFEFF${csv}` };
  }
  if (path === "workbench/tasks/transfer" && method === "POST") {
    return transferTasks(userId, (body.taskIds as string[]) || [], String(body.toUserId || ""), String(body.reason || ""));
  }
  if (path === "panorama/executive" && method === "GET") return panoramaExecutive(userId, q(input));
  if (path === "panorama/domains" && method === "GET") return panoramaDomains(userId, q(input));
  if (path === "panorama/contracts" && method === "GET") return panoramaContracts(userId, q(input));
  if (path === "audit-logs" && method === "GET") return queryAuditLogs(userId, input.query || {});
  if (path === "audit-logs/export" && method === "GET") {
    const file = await exportAuditLogs(userId, input.query || {});
    return { attachment: true, ...file };
  }
  if (path.startsWith("audit-logs/") && method === "GET") return auditLogDetail(userId, path.slice("audit-logs/".length));
  if (path === "admin/acl-matrix" && method === "GET") return getAclState();
  if (path === "admin/acl-matrix" && method === "POST") {
    return saveAclMatrixGoverned(userId, { matrix: body.matrix ?? body, reason: body.reason ? String(body.reason) : undefined, baseVersion: body.baseVersion == null ? undefined : Number(body.baseVersion) });
  }
  if (path === "admin/acl-matrix/preview" && method === "POST") return previewVisible(String(body.roleCode || ""), body.matrix);
  if (path === "templates" && method === "GET") return { templates: TEMPLATES };
  if (path === "contracts/import-oa" && method === "POST") return importOa(userId, String(body.oaNo || ""));
  if (path === "rules" && method === "GET") return { rules: await listRules() };
  if (path === "rules" && method === "POST") {
    return saveRule(userId, { code: String(body.code || ""), question: String(body.question || ""), action: body.action === "BLOCK" ? "BLOCK" : "WARN", dsl: body.dsl ? String(body.dsl) : undefined, id: body.id ? String(body.id) : undefined });
  }
  if (path.startsWith("rules/") && path.endsWith("/toggle") && method === "POST") {
    return toggleRule(userId, path.split("/")[1], body.enabled !== false);
  }
  if (path.startsWith("rules/") && path.endsWith("/submit-review") && method === "POST") return submitRuleReview(userId, path.split("/")[1]);
  if (path === "routes" && method === "GET") return { routes: await listRoutes() };
  if (path === "routes" && method === "PUT") {
    return saveRouteDraft(userId, (body.bands as { minAmount: number; maxAmount: number | null; label: string; nodes: string[]; days: number }[]) || []);
  }
  if (path === "routes/submit-review" && method === "POST") return submitRouteReview(userId);
  if (path === "routes/review" && method === "POST") return reviewRoutes(userId, body.decision === "REJECT" ? "REJECT" : "APPROVE");
  if (path === "routes/preview" && method === "POST") {
    const plan = planRoute({
      categoryL1: String(body.categoryL1 || "销售"),
      categoryL2: String(body.categoryL2 || "产品与服务销售合同"),
      pricingMode: "FIXED",
      originalAmount: Number(body.amount || 0),
    });
    if (!plan.ok) throw new ApiError(plan.error.code, 400, plan.error.message);
    const bands = await publishedAmountBands();
    const applied = bands.length ? applyAmountBands(plan.data, bands) : plan.data;
    if (!applied) throw new ApiError("ERR-ROUTE-001", 422, "金额未落入已发布档位");
    return { plan: applied, source: bands.length ? "published" : "engine" };
  }
  if (path.startsWith("risk/items/") && path.endsWith("/draft") && method === "POST") {
    const id = path.split("/")[2];
    const actor = await loadActor(userId);
    const item = await prisma.riskItem.findUnique({ where: { id } });
    if (!item) throw new ApiError("ERR-AUTH-001", 404);
    await prisma.riskItem.update({ where: { id }, data: { draftJson: JSON.stringify(body), revision: { increment: 1 } } });
    await audit(actor.id, "risk.dispose", "risk", id, "draft");
    return { saved: true };
  }
  if (path.startsWith("risk/items/") && path.endsWith("/transfer") && method === "POST") {
    const id = path.split("/")[2];
    const actor = await loadActor(userId);
    const item = await prisma.riskItem.findUnique({ where: { id }, include: { package: true } });
    if (!item?.package || item.package.assigneeId !== actor.id) throw new ApiError("ERR-AUTH-001");
    const target = await prisma.user.findUnique({ where: { id: String(body.toUserId || "") } });
    if (!target?.active) throw new ApiError("ERR-AUTH-005");
    await prisma.riskPackage.update({ where: { id: item.package.id }, data: { assigneeId: target.id } });
    await prisma.riskItem.update({ where: { id }, data: { action: "TRANSFER", reason: String(body.reason || "转交会签"), status: "ESCALATED", disposeBy: actor.id } });
    await audit(actor.id, "risk.dispose", "risk", id, `TRANSFER ${target.id}`);
    return { transferred: true };
  }
  return undefined;
}

async function importOa(userId: string, oaNo: string) {
  const actor = await loadActor(userId);
  if (actor.roleCode !== "ROLE-01" && actor.roleCode !== "ROLE-02") throw new ApiError("ERR-AUTH-003", 403, "仅经办人或业务负责人可发起");
  if (!oaNo.trim()) throw new ApiError("ERR-FIELD-001", 422, "缺少商机号");
  const party = await prisma.counterparty.findFirst();
  if (!party) throw new ApiError("ERR-ROUTE-001", 400, "相对方不存在");
  const { createContract } = await import("./engine");
  const created = await createContract(userId, {
    name: `OA ${oaNo}`,
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    counterpartyId: party.id,
    pricingMode: "FIXED",
    bodyText: `商机号 ${oaNo}\n相对方：${party.name}\n`,
    mode: "oa",
    oaNo,
  });
  await audit(actor.id, "contract.extract", "contract", created.contractId, "降级：OA 适配器不可用，转手工");
  return { ...created, degraded: true, reason: "OA 适配器不可用，已转为手工填写" };
}

export async function syncInitiateContract(contractId: string) {
  const fields = await prisma.contractField.findMany({ where: { contractId } });
  if (!usesInitiateSchema(fields.map((field) => field.key))) return;
  const missing = missingInitiateFields(fields);
  if (missing.length) throw new ApiError("ERR-FIELD-001", 422, missing.join("、"));
}
