import { createHash } from "crypto";
import type { Prisma } from "@prisma/client";
import { buildGeo, regionOf } from "@/domain/geo";
import { confidenceBand, DEFAULT_STAGE_SLA, dwellDays, isOverdue, PIPELINE, round1, slaState, stageName, stageOf, type SlaState, type StageKey } from "@/domain/flow-sla";
import { financeLooksAbnormal, isFalsePositiveFeedback, isOpenRisk, requiredFieldGap, shanghaiDay, type DomainRow } from "@/domain/six-domains";
import { audit, cfg, loadActor } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";
import { canOpenPanorama, panoramaRoleSet } from "./menu";
import { loadRoleDesk } from "./role-desk";
import { domainsFromFacts, factsFromRows, loadSideFacts } from "./six-domains";

type Actor = Awaited<ReturnType<typeof loadActor>>;

const DAY = 86400000;

function sha(text: string) {
  return createHash("sha1").update(text).digest("hex").slice(0, 12);
}

function ymd(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function inRange(date: Date, range: string, now: Date) {
  const key = ymd(date);
  const today = ymd(now);
  if (range === "week") {
    const start = ymd(new Date(now.getTime() - 6 * DAY));
    return key >= start && key <= today;
  }
  if (range === "quarter") {
    const month = Number(today.slice(5, 7));
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const start = `${today.slice(0, 4)}-${String(qStartMonth).padStart(2, "0")}-01`;
    return key >= start && key <= today;
  }
  return key.slice(0, 7) === today.slice(0, 7);
}

export type BoardQuery = {
  centerId?: string;
  entityId?: string;
  deptId?: string;
  range?: string;
  tier?: string;
  stage?: string;
  sla?: string;
  assignee?: string;
  risk?: string;
  bucket?: string;
  health?: string;
  backlog?: string;
  inflight?: string;
  q?: string;
  region?: string;
  page?: string;
  pageSize?: string;
  load?: string;
  view?: string;
  dataVersion?: string;
  tab?: string;
  status?: string;
  domain?: string;
  fp?: string;
  formality?: string;
  missing?: string;
  seal?: string;
  band?: string;
  day?: string;
  lens?: string;
};

async function assertPanorama(actor: Actor) {
  const roles = await panoramaRoleSet();
  if (!canOpenPanorama(actor.roleCode, actor.accountKind, roles)) {
    await audit(actor.id, "ACCESS_DENIED", "route", "/api/v3/panorama", `ERR-AUTH-003 role=${actor.roleCode} module=M-01 verb=panorama`, { result: "BLOCKED", category: "DENIED" });
    throw new ApiError("ERR-AUTH-003", 403, "无权查看全流程全景");
  }
}

async function contractWhere(actor: Actor, query: BoardQuery): Promise<Prisma.ContractWhereInput> {
  const and: Prisma.ContractWhereInput[] = [];
  if (actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-10") {
    if (query.centerId) and.push({ centerId: query.centerId });
  } else if (actor.accountKind === "CENTER_ADMIN") {
    const scopes = await prisma.centerAdminScope.findMany({ where: { userId: actor.id }, select: { centerId: true } });
    const ids = [...new Set([...scopes.map((scope) => scope.centerId), actor.homeCenterId].filter((id): id is string => !!id))];
    and.push({ centerId: { in: ids.length ? ids : ["__none__"] } });
    if (query.centerId) and.push({ centerId: query.centerId });
  } else if (actor.roleCode === "ROLE-02") {
    and.push({ departmentId: actor.departmentId });
  } else if (actor.roleCode === "ROLE-06") {
    and.push({ OR: [{ ownerId: actor.id }, { tasks: { some: { assigneeId: actor.id } } }] });
  } else if (actor.roleCode === "ROLE-04") {
    and.push({ legalEntityId: actor.legalEntityId });
  } else {
    and.push({ id: "__none__" });
  }
  if (query.entityId) and.push({ legalEntityId: query.entityId });
  if (query.deptId) and.push({ departmentId: query.deptId });
  if (query.tier === "UNSET") and.push({ OR: [{ amountTier: null }, { amountTier: "" }] });
  else if (query.tier) and.push({ amountTier: query.tier });
  return and.length ? { AND: and } : {};
}

type Row = {
  contractId: string;
  contractNo: string;
  name: string;
  counterparty: string;
  centerId: string;
  centerName: string;
  legalEntityId: string;
  legalEntityName: string;
  departmentId: string;
  departmentName: string;
  amount: number;
  amountTier: string | null;
  status: string;
  stage: string;
  stageName: string;
  nodeName: string;
  assigneeId: string;
  assigneeName: string;
  assigneeDept: string;
  dwellDays: number;
  slaDays: number;
  state: SlaState;
  overdueDays: number;
  taskId: string | null;
  highOpen: number;
  blocked: number;
  minConfidence: number | null;
  pending: boolean;
  archiveLate: boolean;
  perfIssue: boolean;
  partyAlert: boolean;
  createdAt: string;
  updatedAt: string;
  region: string;
  midOpen: number;
  lowOpen: number;
  missingRequired: boolean;
  falsePositive: boolean;
  formalityFast: boolean;
  formalityLowRead: boolean;
  pendingSeal: boolean;
  financeAbnormal: boolean;
};

async function loadRows(actor: Actor, query: BoardQuery, now = new Date()) {
  const where = await contractWhere(actor, query);
  const slaRaw = await cfg("sla.stage.review", "");
  const reviewSla = Number(slaRaw) || DEFAULT_STAGE_SLA.review;
  const sla: Record<string, number> = { ...DEFAULT_STAGE_SLA, review: reviewSla };
  const contracts = await prisma.contract.findMany({
    where,
    include: {
      owner: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
      legalEntity: { select: { id: true, name: true } },
      center: { select: { id: true, name: true, code: true } },
      parties: { include: { counterparty: { select: { name: true } } } },
      tasks: { where: { status: "PENDING" }, orderBy: { createdAt: "asc" } },
      risks: { select: { id: true, level: true, status: true, ruleCode: true } },
      fields: { select: { key: true, label: true, value: true, confidence: true, source: true, confirmed: true } },
      archives: { select: { status: true, due: true } },
      issues: { select: { status: true } },
      plans: { select: { due: true, confirmed: true, status: true } },
      seals: { select: { id: true } },
      finances: { select: { status: true } },
    },
  });
  const ids = contracts.map((contract) => contract.id);
  const assigneeIds = [...new Set(contracts.flatMap((contract) => contract.tasks.map((task) => task.assigneeId)))];
  const [people, alerts, feedback, signals] = await Promise.all([
    assigneeIds.length ? prisma.user.findMany({ where: { id: { in: assigneeIds } }, include: { department: true } }) : Promise.resolve([]),
    ids.length ? prisma.monitoringAlert.findMany({ where: { contractId: { in: ids }, status: { in: ["OPEN", "ACKED"] } } }) : Promise.resolve([]),
    prisma.aiFeedback.findMany({ where: { riskItemId: { in: contracts.flatMap((contract) => contract.risks.map((risk) => risk.id)).slice(0, 5000).concat("__none__") } } }),
    ids.length ? prisma.formalitySignal.findMany({ where: { contractId: { in: ids } } }) : Promise.resolve([]),
  ]);
  const person = new Map(people.map((user) => [user.id, user]));
  const alertSet = new Set(alerts.map((alert) => alert.contractId).filter((id): id is string => !!id));
  const riskContract = new Map<string, string>();
  for (const contract of contracts) {
    for (const risk of contract.risks) riskContract.set(risk.id, contract.id);
  }
  const fpContracts = new Set<string>();
  for (const contract of contracts) {
    if (contract.risks.some((risk) => risk.status === "FALSE_POSITIVE")) fpContracts.add(contract.id);
  }
  for (const item of feedback) {
    if (!isFalsePositiveFeedback(item)) continue;
    const contractId = riskContract.get(item.riskItemId);
    if (contractId) fpContracts.add(contractId);
  }
  const fastContracts = new Set(signals.filter((signal) => signal.sig02 >= 0.6).map((signal) => signal.contractId));
  const lowReadContracts = new Set(signals.filter((signal) => signal.sig06 >= 0.6).map((signal) => signal.contractId));
  const rows: Row[] = contracts.map((contract) => {
    const stage = stageOf(contract.status);
    const stageKey = stage === "terminated" || stage === "other" ? "draft" : stage;
    const task = contract.tasks[0];
    const who = task ? person.get(task.assigneeId) : undefined;
    const region = regionOf([contract.center?.name, contract.center?.code, contract.legalEntity.name, contract.department.name].filter(Boolean).join(" "));
    const from = task?.createdAt || contract.updatedAt;
    const dwell = dwellDays(from, now);
    const slaDays = stage === "closed" || stage === "terminated" ? 0 : sla[stageKey] || 5;
    const state = slaState(dwell, slaDays);
    const openRisks = contract.risks.filter((risk) => isOpenRisk(risk.status));
    const confidences = contract.fields.map((field) => field.confidence).filter((value) => Number.isFinite(value));
    const archiveLate = (stage === "sign" && isOverdue(state) && contract.archives.length === 0) || contract.archives.some((archive) => archive.due && archive.due < ymd(now) && archive.status !== "ACCEPTED");
    const perfIssue = contract.issues.some((issue) => !["CLOSED", "DONE"].includes(issue.status)) || contract.plans.some((plan) => !plan.confirmed && plan.due && plan.due < ymd(now));
    const financeAbnormal = perfIssue || contract.finances.some((txn) => financeLooksAbnormal(txn.status));
    return {
      contractId: contract.id,
      contractNo: contract.contractNo,
      name: contract.name,
      counterparty: contract.parties[0]?.counterparty.name || "",
      centerId: contract.centerId || "",
      centerName: contract.center?.name || "未归属中心",
      legalEntityId: contract.legalEntityId,
      legalEntityName: contract.legalEntity.name,
      departmentId: contract.departmentId,
      departmentName: contract.department.name,
      amount: contract.approvalAmount ?? contract.originalAmount ?? 0,
      amountTier: contract.amountTier,
      status: contract.status,
      stage: stage === "other" ? "draft" : stage,
      stageName: stage === "terminated" ? "已终止" : stageName(stageKey),
      nodeName: task?.nodeName || contract.currentNode || "",
      assigneeId: task?.assigneeId || contract.ownerId,
      assigneeName: who?.name || contract.owner.name,
      assigneeDept: who?.department.name || contract.department.name,
      dwellDays: round1(dwell),
      slaDays,
      state,
      overdueDays: isOverdue(state) ? round1(dwell - slaDays) : 0,
      taskId: task?.id || null,
      highOpen: openRisks.filter((risk) => risk.level === "HIGH" || risk.level === "BLOCK").length,
      blocked: openRisks.filter((risk) => risk.level === "BLOCK").length,
      midOpen: openRisks.filter((risk) => risk.level === "MID").length,
      lowOpen: openRisks.filter((risk) => risk.level === "LOW").length,
      minConfidence: confidences.length ? Math.min(...confidences) : null,
      pending: !!task,
      archiveLate,
      perfIssue,
      partyAlert: alertSet.has(contract.id),
      missingRequired: contract.aiIncomplete || requiredFieldGap(contract.fields, contract.categoryL1, contract.categoryL2),
      falsePositive: fpContracts.has(contract.id),
      formalityFast: fastContracts.has(contract.id),
      formalityLowRead: lowReadContracts.has(contract.id),
      pendingSeal: (contract.status === "SEALING" || contract.status === "FINAL_LOCKED") && contract.seals.length === 0,
      financeAbnormal,
      createdAt: contract.createdAt.toISOString(),
      updatedAt: contract.updatedAt.toISOString(),
      region,
    };
  });
  const geo = buildGeo(contracts.map((contract) => {
    const region = regionOf([contract.center?.name, contract.center?.code, contract.legalEntity.name, contract.department.name].filter(Boolean).join(" "));
    const who = contract.tasks[0] ? person.get(contract.tasks[0].assigneeId) : undefined;
    return { createdAt: contract.createdAt, region, assigneeRegion: who ? regionOf(who.department.name) : region };
  }), now);
  const fields = contracts.flatMap((contract) => contract.fields);
  const since = new Date(now.getTime() - 7 * DAY);
  const centerIds = [...new Set(rows.map((row) => row.centerId).filter(Boolean))];
  const audits = await prisma.auditEvent.findMany({
    where: {
      createdAt: { gte: since },
      ...(actor.accountKind === "CENTER_ADMIN" && centerIds.length ? { centerId: { in: centerIds } } : {}),
      OR: [{ category: "DENIED" }, { action: "acl.matrix" }, { action: "ACCESS_DENIED" }, { category: "PERMISSION" }],
    },
    take: 500,
  });
  const dataVersion = sha(rows.map((row) => `${row.contractId}:${row.updatedAt}:${row.highOpen}:${row.minConfidence ?? ""}`).join("|") + `|f${fields.length}|a${audits.length}`);
  return { rows, fields, feedback, signals, alerts, audits, dataVersion, now, contracts, geo };
}

function stack(rows: Row[]) {
  return {
    normal: rows.filter((row) => row.state === "normal").length,
    warn: rows.filter((row) => row.state === "warn").length,
    overdue: rows.filter((row) => row.state === "overdue").length,
    severe: rows.filter((row) => row.state === "severe").length,
  };
}

export async function panoramaExecutive(userId: string, query: BoardQuery) {
  const actor = await loadActor(userId);
  await assertPanorama(actor);
  const now = new Date();
  const range = query.range || "month";
  const snap = await loadRows(actor, query, now);
  const active = snap.rows.filter((row) => row.stage !== "closed" && row.stage !== "terminated");
  const inflight = active.filter((row) => ["draft", "review", "decide", "sign"].includes(row.stage));
  const overdueRows = inflight.filter((row) => isOverdue(row.state));
  const closed = snap.rows.filter((row) => row.stage === "closed" && inRange(new Date(row.updatedAt), range, now));
  const weekAgo = now.getTime() - 7 * DAY;
  const prevAgo = now.getTime() - 14 * DAY;
  const born = (from: number, to: number) => inflight.filter((row) => {
    const ts = new Date(row.createdAt).getTime();
    return ts >= from && ts < to;
  }).length;
  const amount = inflight.reduce((sum, row) => sum + row.amount, 0);
  const backlog = inflight.filter((row) => row.pending);
  const stages = PIPELINE.map((stage) => {
    const list = stage.key === "closed" ? closed : inflight.filter((row) => row.stage === stage.key);
    const late = list.filter((row) => isOverdue(row.state));
    const avg = list.length ? round1(list.reduce((sum, row) => sum + row.dwellDays, 0) / list.length) : 0;
    return {
      key: stage.key,
      name: stage.name,
      count: list.length,
      amount: list.reduce((sum, row) => sum + row.amount, 0),
      share: inflight.length && stage.key !== "closed" ? round1((list.length / inflight.length) * 100) : 0,
      avgDwellDays: avg,
      overdue: late.length,
    };
  });
  const dimension = query.load === "center" || query.load === "assignee" || query.load === "dept" ? query.load : "dept";
  const groups = new Map<string, { id: string; name: string; dept: string; rows: Row[] }>();
  for (const row of inflight) {
    const id = dimension === "center" ? row.centerId || row.centerName : dimension === "assignee" ? row.assigneeId : row.departmentId;
    const name = dimension === "center" ? row.centerName : dimension === "assignee" ? row.assigneeName : row.departmentName;
    const dept = dimension === "assignee" ? row.assigneeDept : row.departmentName;
    const bucket = groups.get(id) || { id, name, dept, rows: [] };
    bucket.rows.push(row);
    groups.set(id, bucket);
  }
  const load = [...groups.values()]
    .map((group) => ({ id: group.id, name: group.name, dept: group.dept, ...stack(group.rows), total: group.rows.length }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 7);
  const fields = snap.fields;
  const bands = { high: 0, mid: 0, low: 0 };
  const lowByField = new Map<string, { key: string; label: string; count: number }>();
  for (const field of fields) {
    const band = confidenceBand(field.confidence);
    bands[band] += 1;
    if (band === "low") {
      const current = lowByField.get(field.key) || { key: field.key, label: field.label, count: 0 };
      current.count += 1;
      lowByField.set(field.key, current);
    }
  }
  const feedback = snap.feedback;
  const adopted = feedback.filter((item) => item.type === "ADOPT" || item.type === "REWRITE").length;
  const avgConfidence = fields.length ? round1((fields.reduce((sum, field) => sum + field.confidence, 0) / fields.length) * 100) : null;
  const manual = fields.filter((field) => field.source === "MANUAL").length;
  const dwell = {
    le2: inflight.filter((row) => row.dwellDays <= 2).length,
    d3to5: inflight.filter((row) => row.dwellDays > 2 && row.dwellDays <= 5).length,
    d6to10: inflight.filter((row) => row.dwellDays > 5 && row.dwellDays <= 10).length,
    gt10: inflight.filter((row) => row.dwellDays > 10 || isOverdue(row.state)).length,
  };
  const longest = inflight.slice().sort((a, b) => b.dwellDays - a.dwellDays)[0] || null;
  const auditDenied = snap.audits.filter((event) => event.category === "DENIED" || event.action === "ACCESS_DENIED" || event.result === "BLOCKED").length;
  const auditPerm = snap.audits.filter((event) => event.action === "acl.matrix" || event.category === "PERMISSION").length;
  const centers = [...new Map(snap.rows.map((row) => [row.centerId, row.centerName])).entries()].filter(([id]) => id).map(([id, name]) => ({ id, name }));
  const entities = [...new Map(snap.rows.map((row) => [row.legalEntityId, row.legalEntityName])).entries()].map(([id, name]) => ({ id, name }));
  return {
    asOf: now.toISOString(),
    dataVersion: snap.dataVersion,
    range,
    empty: snap.rows.length === 0,
    filters: { centers, entities },
    kpi: {
      inFlight: inflight.length,
      inFlightAmount: amount,
      weekDelta: born(weekAgo, now.getTime() + 1) - born(prevAgo, weekAgo),
      stageCount: stages.filter((stage) => stage.key !== "closed" && stage.count > 0).length,
      overdue: overdueRows.length,
      overdueRate: inflight.length ? round1((overdueRows.length / inflight.length) * 100) : 0,
      overdueReview: overdueRows.filter((row) => row.stage === "review").length,
      overdueDecide: overdueRows.filter((row) => row.stage === "decide").length,
      overdueSign: overdueRows.filter((row) => row.stage === "sign").length,
      backlog: backlog.length,
      countersignPending: backlog.filter((row) => row.nodeName.includes("会签") || row.status === "COUNTERSIGNING").length,
      backlogOverdue: backlog.filter((row) => isOverdue(row.state)).length,
      highOpen: inflight.reduce((sum, row) => sum + row.highOpen, 0),
      blocked: inflight.reduce((sum, row) => sum + row.blocked, 0),
      highContracts: inflight.filter((row) => row.highOpen > 0).length,
      avgConfidence,
      lowConfidence: bands.low,
      health: inflight.filter((row) => row.archiveLate).length + inflight.filter((row) => row.perfIssue).length + snap.alerts.length,
    },
    stages,
    load: { dimension, rows: load },
    ai: {
      adoptRate: feedback.length ? round1((adopted / feedback.length) * 100) : null,
      lowRecheck: bands.low,
      manualRate: fields.length ? round1((manual / fields.length) * 100) : null,
      bands,
      topLowFields: [...lowByField.values()].sort((a, b) => b.count - a.count).slice(0, 6),
      formality: snap.signals.filter((signal) => signal.indexScore > 0.45).length,
    },
    health: {
      sealArchive: inflight.filter((row) => row.archiveLate).length,
      perf: inflight.filter((row) => row.perfIssue).length,
      counterparty: snap.alerts.length,
      audit7d: auditDenied + auditPerm,
      auditDenied,
      auditPerm,
    },
    dwell,
    longest: longest ? { contractNo: longest.contractNo, contractId: longest.contractId, days: longest.dwellDays } : null,
    geo: snap.geo,
    domains: await domainSnapshot(actor, snap.rows, snap.fields, snap.contracts.flatMap((contract) => contract.risks.map((risk) => risk.id)), now),
  };
}

function toDomainRow(row: Row): DomainRow {
  return {
    contractId: row.contractId,
    amount: row.amount,
    amountTier: row.amountTier,
    stage: row.stage,
    state: row.state,
    dwellDays: row.dwellDays,
    createdAt: row.createdAt,
    pending: row.pending,
    highOpen: row.highOpen,
    midOpen: row.midOpen,
    lowOpen: row.lowOpen,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    assigneeId: row.assigneeId,
    assigneeName: row.assigneeName,
    centerId: row.centerId,
    centerName: row.centerName,
    archiveLate: row.archiveLate,
    partyAlert: row.partyAlert,
    missingRequired: row.missingRequired,
    falsePositive: row.falsePositive,
    formalityFast: row.formalityFast,
    formalityLowRead: row.formalityLowRead,
    pendingSeal: row.pendingSeal,
    financeAbnormal: row.financeAbnormal,
    minConfidence: row.minConfidence,
  };
}

async function domainSnapshot(actor: Actor, rows: Row[], fields: { confidence: number }[], riskIds: string[], now: Date) {
  const centerIds = [...new Set(rows.map((row) => row.centerId).filter(Boolean))];
  const auditAll = actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-10" || actor.roleCode === "ROLE-04" || actor.roleCode === "ROLE-06";
  const scopeAll = actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-10";
  const side = await loadSideFacts({
    contractIds: rows.map((row) => row.contractId),
    riskIds,
    now,
    centerIds,
    auditAll,
    scopeAll,
  });
  return domainsFromFacts(factsFromRows(rows.map(toDomainRow), fields, now, side));
}

export async function panoramaDomains(userId: string, query: BoardQuery) {
  const data = await panoramaExecutive(userId, query);
  return { asOf: data.asOf, dataVersion: data.dataVersion, empty: data.empty, domains: data.domains };
}

function applyDrill(rows: Row[], query: BoardQuery) {
  return rows.filter((row) => {
    if (query.inflight === "1" && (row.stage === "closed" || row.stage === "terminated")) return false;
    if (query.stage && row.stage !== query.stage) return false;
    if (query.sla === "overdue" && !isOverdue(row.state)) return false;
    if (query.sla && query.sla !== "overdue" && row.state !== query.sla) return false;
    if (query.assignee && row.assigneeId !== query.assignee) return false;
    if (query.deptId && row.departmentId !== query.deptId) return false;
    if (query.risk === "high" && row.highOpen < 1) return false;
    if (query.risk === "mid" && row.midOpen < 1) return false;
    if (query.risk === "low" && row.lowOpen < 1) return false;
    if (query.bucket === "low" && (row.minConfidence == null || confidenceBand(row.minConfidence) !== "low")) return false;
    if (query.band === "low" && (row.minConfidence == null || confidenceBand(row.minConfidence) !== "low")) return false;
    if (query.band === "mid" && (row.minConfidence == null || confidenceBand(row.minConfidence) !== "mid")) return false;
    if (query.band === "high" && (row.minConfidence == null || confidenceBand(row.minConfidence) !== "high")) return false;
    if (query.backlog === "1" && !row.pending) return false;
    if (query.health === "seal" && !row.archiveLate) return false;
    if (query.health === "perf" && !row.perfIssue) return false;
    if (query.health === "finance" && !row.financeAbnormal) return false;
    if (query.health === "party" && !row.partyAlert) return false;
    if (query.fp === "1" && !row.falsePositive) return false;
    if (query.formality === "fast" && !row.formalityFast) return false;
    if (query.formality === "read" && !row.formalityLowRead) return false;
    if (query.missing === "1" && !row.missingRequired) return false;
    if (query.seal === "pending" && !row.pendingSeal) return false;
    if (query.day && shanghaiDay(new Date(row.createdAt)) !== query.day) return false;
    if (query.region && row.region !== query.region) return false;
    if (query.q) {
      const text = `${row.name} ${row.contractNo} ${row.counterparty} ${row.assigneeName}`.toLowerCase();
      if (!text.includes(query.q.toLowerCase())) return false;
    }
    return true;
  });
}

export async function panoramaContracts(userId: string, query: BoardQuery) {
  const actor = await loadActor(userId);
  await assertPanorama(actor);
  const snap = await loadRows(actor, query);
  const base = query.inflight === "1" || query.stage || query.sla || query.risk || query.backlog ? snap.rows : snap.rows;
  const filtered = applyDrill(base, query).sort((a, b) => b.dwellDays - a.dwellDays);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
  const page = Math.max(1, Number(query.page) || 1);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);
  const overdue = filtered.filter((row) => isOverdue(row.state));
  const conf = filtered.map((row) => row.minConfidence).filter((value): value is number => value != null);
  return {
    asOf: snap.now.toISOString(),
    dataVersion: snap.dataVersion,
    stale: !!(query.dataVersion && query.dataVersion !== snap.dataVersion),
    total: filtered.length,
    page,
    pageSize,
    summary: {
      matched: filtered.length,
      amount: filtered.reduce((sum, row) => sum + row.amount, 0),
      avgOverdue: overdue.length ? round1(overdue.reduce((sum, row) => sum + row.overdueDays, 0) / overdue.length) : 0,
      highOpen: filtered.reduce((sum, row) => sum + row.highOpen, 0),
      minConfidence: conf.length ? round1(Math.min(...conf) * 100) : null,
      people: new Set(filtered.map((row) => row.assigneeId)).size,
      severe: filtered.filter((row) => row.state === "severe").length,
    },
    items,
  };
}

type WorkItem = {
  taskId: string;
  contractId: string;
  contractNo: string;
  title: string;
  stage: string;
  stageName: string;
  fromDept: string;
  fromUser: string;
  dwellDays: number;
  risk: "HIGH" | "MID" | "LOW" | "NONE";
  sla: { state: SlaState; overDays: number };
  aiHits: string[];
  actions: ("review" | "handle" | "transfer")[];
  tab: "todo" | "done" | "cc" | "returned";
  status: "pending" | "reviewing" | "returned" | "submitted";
  href: string;
  region: string;
};

function riskOf(levels: string[]): WorkItem["risk"] {
  if (levels.some((level) => level === "HIGH" || level === "BLOCK")) return "HIGH";
  if (levels.includes("MID")) return "MID";
  if (levels.includes("LOW")) return "LOW";
  return "NONE";
}

export async function workbenchBoard(userId: string, query: BoardQuery) {
  const actor = await loadActor(userId);
  const now = new Date();
  const tasks = await prisma.approvalTask.findMany({
    where: { assigneeId: actor.id },
    include: {
      contract: {
        include: {
          owner: true,
          department: true,
          legalEntity: true,
          center: true,
          parties: { include: { counterparty: true } },
          risks: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  const notifications = await prisma.notificationEvent.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const ownedReturned = await prisma.contract.findMany({
    where: { ownerId: actor.id, status: "RETURNED" },
    include: { owner: true, department: true, risks: true, parties: { include: { counterparty: true } } },
  });
  const items: WorkItem[] = [];
  for (const task of tasks) {
    const contract = task.contract;
    const stage = stageOf(contract.status);
    const stageKey = (stage === "terminated" || stage === "other" ? "draft" : stage) as StageKey;
    const dwell = dwellDays(task.createdAt, now);
    const slaDays = task.dueAt ? Math.max(0.1, dwellDays(task.createdAt, task.dueAt)) : DEFAULT_STAGE_SLA[stageKey] || 5;
    const state = slaState(dwell, slaDays);
    const open = task.status === "PENDING";
    const returned = contract.status === "RETURNED";
    const status: WorkItem["status"] = returned ? "returned" : !open ? "submitted" : contract.status === "BUSINESS_REVIEW" || contract.status === "DECIDING" ? "reviewing" : "pending";
    const tab: WorkItem["tab"] = !open ? "done" : returned ? "returned" : "todo";
    const review = ["COUNTERSIGN", "BUSINESS", "VOTE"].includes(task.kind);
    items.push({
      taskId: task.id,
      contractId: contract.id,
      contractNo: contract.contractNo,
      title: contract.name,
      stage: stageKey,
      stageName: task.nodeName || stageName(stageKey),
      fromDept: contract.department.name,
      fromUser: contract.owner.name,
      dwellDays: round1(dwell),
      risk: riskOf(contract.risks.map((risk) => risk.level)),
      sla: { state, overDays: isOverdue(state) ? round1(Math.max(0, dwell - slaDays)) : 0 },
      aiHits: contract.risks.filter((risk) => risk.status === "PENDING" || risk.status === "OPEN").slice(0, 3).map((risk) => risk.title),
      actions: open ? [review ? "review" : "handle", "transfer"] : [],
      tab,
      status,
      href: review ? `/m/04?id=${contract.id}` : `/m/03?id=${contract.id}`,
      region: regionOf([contract.center?.name, contract.center?.code, contract.legalEntity.name, contract.department.name].filter(Boolean).join(" ")),
    });
  }
  for (const contract of ownedReturned) {
    if (items.some((item) => item.contractId === contract.id && item.tab === "returned")) continue;
    items.push({
      taskId: `own-${contract.id}`,
      contractId: contract.id,
      contractNo: contract.contractNo,
      title: contract.name,
      stage: "draft",
      stageName: "已退回",
      fromDept: contract.department.name,
      fromUser: contract.owner.name,
      dwellDays: round1(dwellDays(contract.updatedAt, now)),
      risk: riskOf(contract.risks.map((risk) => risk.level)),
      sla: { state: "overdue", overDays: round1(dwellDays(contract.updatedAt, now)) },
      aiHits: contract.risks.slice(0, 2).map((risk) => risk.title),
      actions: ["handle"],
      tab: "returned",
      status: "returned",
      href: `/m/02?id=${contract.id}`,
      region: regionOf([contract.department.name].join(" ")),
    });
  }
  for (const note of notifications) {
    items.push({
      taskId: note.id,
      contractId: "",
      contractNo: "",
      title: note.title,
      stage: "",
      stageName: note.channel,
      fromDept: "",
      fromUser: "系统",
      dwellDays: round1(dwellDays(note.createdAt, now)),
      risk: "NONE",
      sla: { state: "normal", overDays: 0 },
      aiHits: [note.body],
      actions: [],
      tab: "cc",
      status: "pending",
      href: "/m/01",
      region: "unassigned",
    });
  }
  const by = (tab: WorkItem["tab"]) => items.filter((item) => item.tab === tab);
  const todo = by("todo");
  const riskDist = {
    high: todo.filter((item) => item.risk === "HIGH").length,
    mid: todo.filter((item) => item.risk === "MID").length,
    low: todo.filter((item) => item.risk === "LOW").length,
  };
  const statusDist = {
    pending: todo.filter((item) => item.status === "pending").length,
    reviewing: todo.filter((item) => item.status === "reviewing").length,
    returned: items.filter((item) => item.status === "returned").length,
    submitted: by("done").length,
  };
  const doneWeek = by("done").filter((item) => item.dwellDays <= 7);
  const onTime = by("done").filter((item) => item.sla.state === "normal" || item.sla.state === "warn");
  const roles = await panoramaRoleSet();
  const desk = await loadRoleDesk(actor, {
    items,
    slaRate: by("done").length ? round1((onTime.length / by("done").length) * 100) : null,
    panorama: canOpenPanorama(actor.roleCode, actor.accountKind, roles),
    now,
  });
  const dataVersion = sha(items.map((item) => `${item.taskId}:${item.status}:${item.dwellDays}`).join("|") + `|${desk.rows.map((row) => row.id).join(",")}`);
  const urgent = todo.filter((item) => isOverdue(item.sla.state) || item.sla.state === "warn");
  const priority = [...todo].sort((a, b) => {
    const rank = (item: WorkItem) => (item.sla.state === "severe" || item.sla.state === "overdue" ? 0 : item.sla.state === "warn" ? 1 : item.risk === "HIGH" ? 2 : 3);
    return rank(a) - rank(b) || b.dwellDays - a.dwellDays;
  }).slice(0, 3);
  const dayStart = (offset: number) => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - offset);
    return start;
  };
  const inDay = (date: Date, offset: number) => {
    const start = dayStart(offset);
    const end = dayStart(offset - 1);
    return date >= start && date < end;
  };
  const series = (match: (offset: number) => number) => Array.from({ length: 7 }, (_, index) => match(6 - index));
  const sparks = {
    todayTodo: series((offset) => tasks.filter((task) => task.status === "PENDING" && inDay(task.createdAt, offset)).length),
    urgentOverdue: series((offset) => tasks.filter((task) => task.status === "PENDING" && task.dueAt && task.dueAt < dayStart(offset - 1) && task.createdAt <= dayStart(offset - 1)).length),
    assigned: series((offset) => new Set(tasks.filter((task) => inDay(task.createdAt, offset)).map((task) => task.contractId)).size),
    highRisk: series((offset) => tasks.filter((task) => inDay(task.createdAt, offset) && task.contract.risks.some((risk) => risk.level === "HIGH" || risk.level === "BLOCK")).length),
    doneThisWeek: series((offset) => tasks.filter((task) => task.completedAt && inDay(task.completedAt, offset)).length),
  };
  const governance = actor.roleCode === "ROLE-11" || actor.roleCode === "ROLE-12"
    ? {
        pendingReview: await prisma.ruleDef.findMany({ where: { status: "PENDING_REVIEW", NOT: { submittedBy: actor.id } }, take: 8, orderBy: { code: "asc" } }),
        minePending: await prisma.ruleDef.findMany({ where: { status: { in: ["DRAFT", "PENDING_REVIEW"] }, submittedBy: actor.id }, take: 8, orderBy: { code: "asc" } }),
        failedSyncs: await prisma.orgSyncLog.findMany({ where: { OR: [{ summary: { contains: "失败" } }, { summary: { contains: "降级" } }] }, orderBy: { createdAt: "desc" }, take: 6 }),
        degraded: await prisma.integrationCall.count({ where: { degraded: true, createdAt: { gte: new Date(now.getTime() - 86400000) } } }),
      }
    : null;
  return {
    asOf: now.toISOString(),
    dataVersion,
    sparks,
    variant: actor.roleCode === "ROLE-11" ? "config" : actor.roleCode === "ROLE-12" ? "ops" : "personal",
    roleCode: actor.roleCode,
    accountKind: actor.accountKind,
    kpis: {
      todayTodo: todo.length,
      urgentOverdue: urgent.length,
      assigned: new Set(todo.map((item) => item.contractId).filter(Boolean)).size,
      doneThisWeek: doneWeek.length,
      deltas: { todayTodo: 0, urgentOverdue: 0 },
    },
    riskDist,
    statusDist,
    sla: {
      rate: by("done").length ? round1((onTime.length / by("done").length) * 100) : null,
      weekDelta: null,
      deptAvg: null,
    },
    priority,
    counts: { todo: todo.length, done: by("done").length, cc: by("cc").length, returned: by("returned").length },
    config: actor.roleCode === "ROLE-11" ? {
      rules: await prisma.ruleDef.count({ where: { status: { in: ["DRAFT", "PENDING_REVIEW", "REVIEWED"] } } }),
      imports: await prisma.importBatch.count(),
      handovers: await prisma.handover.count(),
      syncFailures: await prisma.orgSyncLog.count({ where: { summary: { contains: "失败" } } }),
      pendingReview: governance?.pendingReview || [],
      minePending: governance?.minePending || [],
      failedSyncs: governance?.failedSyncs || [],
      degraded: governance?.degraded || 0,
    } : null,
    ops: actor.roleCode === "ROLE-12" ? {
      syncs: (await prisma.orgSyncLog.findMany({ orderBy: { createdAt: "desc" }, take: 5 })).map((row) => ({ id: row.id, summary: row.summary, at: row.createdAt.toISOString() })),
      configChanges: await prisma.auditEvent.count({ where: { category: "CONFIG" } }),
      failedSyncs: governance?.failedSyncs || [],
      degraded: governance?.degraded || 0,
    } : null,
    items,
    desk,
    geo: buildGeo([...new Map(tasks.map((task) => [task.contract.id, {
      createdAt: task.contract.createdAt,
      region: regionOf([task.contract.center?.name, task.contract.center?.code, task.contract.legalEntity.name, task.contract.department.name].filter(Boolean).join(" ")),
    }])).values()], now),
  };
}

export function filterWorkbench(items: WorkItem[], query: { tab?: string; risk?: string; status?: string; stage?: string; sla?: string; q?: string; dept?: string; region?: string }) {
  return items.filter((item) => {
    if (query.tab && item.tab !== query.tab) return false;
    if (query.risk && item.risk !== query.risk.toUpperCase()) return false;
    if (query.status && item.status !== query.status) return false;
    if (query.stage && item.stage !== query.stage) return false;
    if (query.sla === "overdue" && !isOverdue(item.sla.state)) return false;
    if (query.sla && query.sla !== "overdue" && item.sla.state !== query.sla) return false;
    if (query.dept && item.fromDept !== query.dept) return false;
    if (query.region && item.region !== query.region) return false;
    if (query.q && !`${item.title} ${item.contractNo} ${item.fromUser} ${item.aiHits.join(" ")}`.toLowerCase().includes(query.q.toLowerCase())) return false;
    return true;
  });
}

export async function transferTasks(userId: string, taskIds: string[], toUserId: string, reason: string) {
  const actor = await loadActor(userId);
  if (!reason.trim()) throw new ApiError("ERR-AUTH-005", 400, "请填写转交原因");
  if (taskIds.length < 1 || taskIds.length > 50) throw new ApiError("ERR-AUTH-005", 400, "单次转交 1–50 条");
  const target = await prisma.user.findUnique({ where: { id: toUserId } });
  if (!target?.active || target.roleCode !== actor.roleCode) throw new ApiError("ERR-AUTH-005");
  const tasks = await prisma.approvalTask.findMany({ where: { id: { in: taskIds } } });
  if (tasks.length !== taskIds.length || tasks.some((task) => task.assigneeId !== actor.id || task.status !== "PENDING")) {
    throw new ApiError("ERR-AUTH-005");
  }
  await prisma.approvalTask.updateMany({ where: { id: { in: taskIds } }, data: { assigneeId: target.id } });
  await audit(actor.id, "workbench.transfer", "task", taskIds.join(","), `${target.id} ${reason}`);
  return { moved: tasks.length };
}
