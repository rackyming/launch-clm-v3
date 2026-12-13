import { stageOf } from "@/domain/flow-sla";
import { normalizeReason } from "@/domain/gates";
import { assertAnyVerb, assertVerb, audit, moduleVerbs, rid } from "./access";
import { prisma } from "./db";
import { closeGaps } from "./engine";
import { ApiError } from "./http";

type Input = {
  method: string;
  path: string;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  userId: string;
};

function num(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function handleJourney(input: Input): Promise<unknown | undefined> {
  const { path, method, userId, body = {} } = input;
  const parts = path.split("/");
  if (path === "risk/reports" && method === "GET") return listReports(userId);
  if (parts[0] === "risk" && parts[1] === "reports" && parts[3] === "status" && method === "POST") {
    return moveReport(userId, parts[2], String(body.status || ""));
  }
  if (path === "risk/ledger" && method === "POST") {
    return registerRisk(userId, {
      contractId: String(body.contractId || ""),
      ruleCode: String(body.ruleCode || ""),
      title: String(body.title || ""),
      level: String(body.level || "MID"),
      detail: String(body.detail || ""),
    });
  }
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "escalate" && method === "POST") return escalateRisk(userId, parts[2], String(body.reason || ""));
  if (parts[0] === "risk" && parts[1] === "items" && parts[3] === "close" && method === "POST") return closeRisk(userId, parts[2], String(body.reason || ""));
  if (path === "borrow" && method === "GET") return listBorrow(userId);
  if (path === "borrow" && method === "POST") {
    return applyBorrow(userId, { contractId: String(body.contractId || ""), purpose: String(body.purpose || ""), until: String(body.until || "") });
  }
  if (parts[0] === "borrow" && parts[2] === "decide" && method === "POST") return decideBorrow(userId, parts[1], body.decision === "REJECT" ? "REJECT" : "APPROVE", String(body.reason || ""));
  if (parts[0] === "borrow" && parts[2] === "return" && method === "POST") return returnBorrow(userId, parts[1]);
  if (parts[0] === "borrow" && parts[2] === "writeoff" && method === "POST") return writeoffBorrow(userId, parts[1], String(body.note || ""));
  if (path === "whitelist" && method === "GET") return listWhitelist();
  if (path === "whitelist" && method === "POST") {
    return saveWhitelist(userId, { category: String(body.category || ""), term: String(body.term || ""), note: String(body.note || "") });
  }
  if (parts[0] === "whitelist" && parts[2] === "review" && method === "POST") return reviewWhitelist(userId, parts[1], body.decision === "REJECT" ? "REJECT" : "APPROVE");
  if (path === "admin/handover/queue" && method === "GET") return handoverQueue(userId, String(input.query?.fromId || ""));
  if (path === "ops/health" && method === "GET") return opsHealth(userId);
  if (path === "ops/calls" && method === "GET") return opsCalls(userId);
  if (parts[0] === "rules" && parts[1] === "candidates" && parts[3] === "promote" && method === "POST") return promoteCandidate(userId, parts[2]);
  if (parts[0] === "contracts" && parts[2] === "close-preview" && method === "GET") return { gaps: await closeGaps(parts[1]) };
  if (path === "efficiency" && method === "GET") return efficiencyBoard(userId);
  if (path === "me/cards" && method === "GET") return myCards(userId);
  return undefined;
}

async function visibleIds(userId: string) {
  const { dashboardBundle } = await import("./queries");
  const bundle = await dashboardBundle(userId);
  return { actor: bundle.actor, ids: bundle.contracts.map((contract) => contract.id), contracts: bundle.contracts };
}

export async function listReports(userId: string) {
  await assertVerb(userId, "M-12", "read");
  const { ids } = await visibleIds(userId);
  const reports = await prisma.riskReport.findMany({
    where: { contractId: { in: ids.length ? ids : ["__none__"] } },
    include: { contract: { select: { name: true, contractNo: true } } },
    orderBy: { createdAt: "desc" },
  });
  const now = Date.now();
  return {
    reports: reports.map((report) => ({
      ...report,
      overdue: report.status !== "CLOSED" && now - report.createdAt.getTime() > 24 * 3600000 && !report.deliveredAt,
      ageHours: Math.round((now - report.createdAt.getTime()) / 3600000),
    })),
  };
}

async function moveReport(userId: string, id: string, status: string) {
  const actor = await assertVerb(userId, "M-12", "write");
  if (!["OPEN", "TRACKING", "CLOSED"].includes(status)) throw new ApiError("ERR-PERF-001", 400, "状态仅支持受理、跟踪、关闭");
  const report = await prisma.riskReport.findUnique({ where: { id } });
  if (!report) throw new ApiError("ERR-PERF-001", 404, "报告不存在");
  await prisma.riskReport.update({
    where: { id },
    data: {
      status,
      deliveredAt: status === "TRACKING" || status === "CLOSED" ? report.deliveredAt || new Date() : report.deliveredAt,
      closedAt: status === "CLOSED" ? new Date() : null,
      ownerId: actor.id,
    },
  });
  await audit(actor.id, "risk.report", "report", id, status);
  return { status };
}

async function registerRisk(userId: string, input: { contractId: string; ruleCode: string; title: string; level: string; detail: string }) {
  const actor = await assertVerb(userId, "M-15", "write");
  if (!input.contractId || !input.title) throw new ApiError("ERR-RISK-002", 400, "请选择合同并填写标题");
  const id = rid("rsk");
  await prisma.riskItem.create({
    data: {
      id,
      contractId: input.contractId,
      ruleCode: input.ruleCode || "MANUAL",
      title: input.title,
      level: ["HIGH", "MID", "LOW", "BLOCK"].includes(input.level) ? input.level : "MID",
      status: "PENDING",
      dimension: "台账登记",
      detail: input.detail || input.title,
      disposeBy: actor.id,
    },
  });
  await prisma.dispositionLog.create({ data: { id: rid("dsp"), riskItemId: id, action: "REGISTER", reason: input.detail || "登记", userId: actor.id } });
  await audit(actor.id, "risk.dispose", "risk", id, "REGISTER");
  return { id };
}

async function escalateRisk(userId: string, id: string, reason: string) {
  const actor = await assertVerb(userId, "M-15", "write");
  if (normalizeReason(reason).length < 2) throw new ApiError("ERR-RISK-002", 400, "升级必须填写理由");
  await prisma.riskItem.update({ where: { id }, data: { status: "ESCALATED", reason, disposeBy: actor.id } });
  await prisma.dispositionLog.create({ data: { id: rid("dsp"), riskItemId: id, action: "ESCALATE", reason, userId: actor.id } });
  return { status: "ESCALATED" };
}

async function closeRisk(userId: string, id: string, reason: string) {
  const actor = await assertVerb(userId, "M-15", "write");
  if (normalizeReason(reason).length < 2) throw new ApiError("ERR-RISK-002", 400, "关闭必须填写理由");
  await prisma.riskItem.update({ where: { id }, data: { status: "RESOLVED", reason, action: "CLOSED", disposeBy: actor.id } });
  await prisma.dispositionLog.create({ data: { id: rid("dsp"), riskItemId: id, action: "CLOSE", reason, userId: actor.id } });
  return { status: "RESOLVED" };
}

export async function listBorrow(userId: string) {
  await assertVerb(userId, "M-14", "read");
  const rows = await prisma.borrowRecord.findMany({ orderBy: { createdAt: "desc" }, take: 80 });
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  const names = new Map(users.map((user) => [user.id, user.name]));
  const contracts = await prisma.contract.findMany({ where: { id: { in: rows.map((row) => row.contractId) } }, select: { id: true, name: true, contractNo: true } });
  const titles = new Map(contracts.map((contract) => [contract.id, contract]));
  return {
    rows: rows.map((row) => ({
      ...row,
      userName: names.get(row.userId) || row.userId,
      approverName: row.approverId ? names.get(row.approverId) || row.approverId : "",
      contractName: titles.get(row.contractId)?.name || row.contractId,
      contractNo: titles.get(row.contractId)?.contractNo || "",
    })),
  };
}

async function applyBorrow(userId: string, input: { contractId: string; purpose: string; until: string }) {
  const actor = await assertVerb(userId, "M-14", "read");
  if (!input.contractId || normalizeReason(input.purpose).length < 2 || !input.until) throw new ApiError("ERR-ARCHIVE-001", 400, "请选择合同、用途和归还日期");
  const id = rid("brw");
  await prisma.borrowRecord.create({ data: { id, contractId: input.contractId, userId: actor.id, purpose: input.purpose.trim(), until: input.until, status: "PENDING" } });
  await audit(actor.id, "archive.accept", "borrow", id, "申请");
  return { id, status: "PENDING" };
}

async function decideBorrow(userId: string, id: string, decision: "APPROVE" | "REJECT", reason: string) {
  const actor = await assertVerb(userId, "M-14", "write");
  const row = await prisma.borrowRecord.findUnique({ where: { id } });
  if (!row) throw new ApiError("ERR-ARCHIVE-001", 404, "借阅单不存在");
  if (row.userId === actor.id) throw new ApiError("ERR-AUTH-003", 403, "不能审批自己的借阅");
  await prisma.borrowRecord.update({ where: { id }, data: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", approverId: actor.id, writeoffNote: reason || null } });
  return { status: decision === "APPROVE" ? "APPROVED" : "REJECTED" };
}

async function returnBorrow(userId: string, id: string) {
  const { actor, verbs } = await loadBorrowActor(userId);
  const row = await prisma.borrowRecord.findUnique({ where: { id } });
  if (!row || (row.userId !== actor.id && !verbs.write)) throw new ApiError("ERR-AUTH-003");
  await prisma.borrowRecord.update({ where: { id }, data: { status: "RETURNED", returnedAt: new Date().toISOString().slice(0, 10) } });
  return { status: "RETURNED" };
}

async function writeoffBorrow(userId: string, id: string, note: string) {
  const actor = await assertVerb(userId, "M-14", "write");
  if (normalizeReason(note).length < 2) throw new ApiError("ERR-ARCHIVE-001", 400, "核销必须填写说明");
  await prisma.borrowRecord.update({ where: { id }, data: { status: "WRITTEN_OFF", writeoffNote: note.trim(), approverId: actor.id } });
  return { status: "WRITTEN_OFF" };
}

async function loadBorrowActor(userId: string) {
  return moduleVerbs(userId, "M-14");
}

async function listWhitelist() {
  const [fields, terms, customers] = await Promise.all([
    prisma.whitelistField.findMany({ orderBy: { label: "asc" } }),
    prisma.whitelistTerm.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.counterparty.findMany({ where: { keyCustomer: true }, select: { id: true, name: true } }),
  ]);
  return { fields, terms, customers };
}

async function saveWhitelist(userId: string, input: { category: string; term: string; note: string }) {
  const actor = await assertVerb(userId, "M-22", "write");
  if (!input.category.trim() || !input.term.trim()) throw new ApiError("ERR-FIELD-001", 422, "分类和词条必填");
  const dup = await prisma.whitelistTerm.findFirst({ where: { category: input.category.trim(), term: input.term.trim(), status: { not: "REJECTED" } } });
  if (dup) throw new ApiError("ERR-FIELD-001", 409, "相同词条已存在");
  const id = rid("wlt");
  await prisma.whitelistTerm.create({ data: { id, category: input.category.trim(), term: input.term.trim(), note: input.note.trim(), status: "PENDING_REVIEW", submittedBy: actor.id } });
  return { id, status: "PENDING_REVIEW" };
}

async function reviewWhitelist(userId: string, id: string, decision: "APPROVE" | "REJECT") {
  const actor = await assertVerb(userId, "M-22", "config");
  const term = await prisma.whitelistTerm.findUnique({ where: { id } });
  if (!term) throw new ApiError("ERR-FIELD-001", 404, "词条不存在");
  if (term.submittedBy === actor.id) throw new ApiError("ERR-RULE-001", 403, "起草人与复核人不能为同一账号");
  const status = decision === "APPROVE" ? "PUBLISHED" : "REJECTED";
  await prisma.whitelistTerm.update({ where: { id }, data: { status, reviewedBy: actor.id } });
  return { status };
}

export async function handoverQueue(userId: string, fromId: string) {
  await assertAnyVerb(userId, [{ moduleCode: "M-24", verb: "write" }, { moduleCode: "M-24", verb: "read" }]);
  if (!fromId) return { contracts: [], tasks: [] };
  const contracts = await prisma.contract.findMany({
    where: { ownerId: fromId, status: { notIn: ["CLOSED", "VOIDED", "REJECTED", "WITHDRAWN"] } },
    select: { id: true, name: true, contractNo: true, status: true },
  });
  const tasks = await prisma.approvalTask.findMany({
    where: { assigneeId: fromId, status: "PENDING" },
    include: { contract: { select: { name: true, contractNo: true } } },
  });
  return {
    contracts,
    tasks: tasks.map((task) => ({ id: task.id, contractId: task.contractId, nodeName: task.nodeName, contractName: task.contract.name, contractNo: task.contract.contractNo })),
  };
}

export async function opsHealth(userId: string) {
  await assertVerb(userId, "M-25", "read");
  const since = new Date(Date.now() - 86400000);
  const calls = await prisma.integrationCall.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" } });
  const groups = new Map<string, { provider: string; total: number; ok: number; degraded: number; latencies: number[] }>();
  for (const call of calls) {
    const bucket = groups.get(call.provider) || { provider: call.provider, total: 0, ok: 0, degraded: 0, latencies: [] };
    bucket.total += 1;
    if (call.ok) bucket.ok += 1;
    if (call.degraded) bucket.degraded += 1;
    bucket.latencies.push(call.latencyMs);
    groups.set(call.provider, bucket);
  }
  return {
    windowHours: 24,
    providers: [...groups.values()].map((bucket) => {
      const sorted = [...bucket.latencies].sort((a, b) => a - b);
      const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] : 0;
      return { provider: bucket.provider, total: bucket.total, successRate: bucket.total ? Math.round((bucket.ok / bucket.total) * 100) : 0, degraded: bucket.degraded, p95 };
    }),
    degraded: calls.filter((call) => call.degraded).length,
  };
}

async function opsCalls(userId: string) {
  await assertVerb(userId, "M-25", "read");
  const calls = await prisma.integrationCall.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
  return { calls };
}

async function promoteCandidate(userId: string, id: string) {
  const actor = await assertVerb(userId, "M-19", "config");
  const candidate = await prisma.ruleCandidate.findUnique({ where: { id } });
  if (!candidate) throw new ApiError("ERR-RULE-001", 404, "候选不存在");
  const code = `RULE-L${id.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
  const existing = await prisma.ruleDef.findUnique({ where: { code } });
  if (existing) return { ruleId: existing.id, code, href: "/m/18?status=review" };
  const rule = await prisma.ruleDef.create({
    data: {
      id: rid("rule"),
      code,
      dimension: candidate.cluster || "学习",
      question: candidate.title,
      action: "WARN",
      execType: "EXACT",
      node: "NODE-02",
      ownerRole: "ROLE-04",
      degrade: "人工复核",
      enabled: false,
      status: "DRAFT",
      version: 1,
      dsl: candidate.note || candidate.title,
      draftedBy: actor.id,
      submittedBy: actor.id,
    },
  });
  await prisma.ruleCandidate.update({ where: { id }, data: { status: "PROMOTED" } });
  await audit(actor.id, "rule.review", "rule", rule.code, "候选转草案");
  return { ruleId: rule.id, code, href: "/m/18?status=review" };
}

export async function myCards(userId: string) {
  const { actor } = await moduleVerbs(userId, "M-06");
  const where = actor.accountKind === "SUPER_ADMIN"
    ? {}
    : actor.roleCode === "ROLE-10"
      ? { contract: { legalEntityId: actor.legalEntityId } }
      : { userId: actor.id };
  return prisma.dingtalkCard.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 40,
    include: { contract: { select: { id: true, name: true, contractNo: true } } },
  });
}

export async function efficiencyBoard(userId: string) {
  await assertVerb(userId, "M-16", "read");
  const { ids, contracts } = await visibleIds(userId);
  const tasks = await prisma.approvalTask.findMany({ where: { contractId: { in: ids.length ? ids : ["__none__"] } } });
  const durations = tasks.filter((task) => task.completedAt).map((task) => (task.completedAt!.getTime() - task.createdAt.getTime()) / 86400000).sort((a, b) => a - b);
  const pick = (ratio: number) => (durations.length ? Math.round(durations[Math.min(durations.length - 1, Math.max(0, Math.ceil(durations.length * ratio) - 1))] * 10) / 10 : null);
  const now = Date.now();
  const pending = tasks.filter((task) => task.status === "PENDING");
  const late = pending.filter((task) => task.dueAt && task.dueAt.getTime() < now);
  const stages = ["draft", "review", "decide", "sign", "closed"].map((key) => ({
    key,
    count: contracts.filter((contract) => stageOf(contract.status) === key).length,
  }));
  const depts = new Map<string, { name: string; count: number; late: number }>();
  const full = await prisma.contract.findMany({
    where: { id: { in: ids.length ? ids : ["__none__"] } },
    select: { id: true, department: { select: { name: true } }, tasks: { select: { status: true, dueAt: true } } },
  });
  for (const contract of full) {
    const name = contract.department.name;
    const bucket = depts.get(name) || { name, count: 0, late: 0 };
    bucket.count += 1;
    if (contract.tasks.some((task) => task.status === "PENDING" && task.dueAt && task.dueAt.getTime() < now)) bucket.late += 1;
    depts.set(name, bucket);
  }
  return {
    p50: pick(0.5),
    p90: pick(0.9),
    overdueRate: pending.length ? Math.round((late.length / pending.length) * 100) : 0,
    pending: pending.length,
    late: late.length,
    stages,
    depts: [...depts.values()],
    sample: num(durations.length) || 0,
  };
}
