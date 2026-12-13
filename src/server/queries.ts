import type { Prisma } from "@prisma/client";
import { accessLevel, redactContract, type Actor } from "@/domain/permissions";
import { opinionVisible } from "@/domain/vote";
import { STATUS_LABEL, TIER_LABEL, type ContractStatus } from "@/domain/catalog";
import { checkReadGate, DEFAULT_MIN_READ_MS } from "@/domain/gates";
import type { BoardTask } from "@/domain/flow-view";
import { currentContractWhere } from "./active-scope";
import { actorAccessOptions, enforceContractCenter, loadActor, contractScope } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";

const TERMINAL = ["CLOSED", "VOIDED", "WITHDRAWN", "REJECTED"];
const OPEN_RISK = ["PENDING", "IN_PROGRESS", "ACCEPTED", "EXPOSURE_RETAINED"];
const DECISION_STATUS = ["DECIDING", "COUNTERSIGNING", "BUSINESS_REVIEW"];

type ScopedContract = {
  id: string;
  ownerId: string;
  departmentId: string;
  legalEntityId: string;
  tasks?: { assigneeId: string }[];
};

type CenterWhere = Prisma.ContractWhereInput | undefined;

const taskContractSelect = {
  id: true,
  name: true,
  contractNo: true,
  ownerId: true,
  departmentId: true,
  legalEntityId: true,
  status: true,
  currentNode: true,
  amountTier: true,
  approvalAmount: true,
  originalAmount: true,
  estimatedCap: true,
  urgent: true,
  simpleChannel: true,
  aiIncomplete: true,
  categoryL1: true,
  categoryL2: true,
  owner: { select: { name: true } },
  department: { select: { name: true } },
  parties: { select: { counterparty: { select: { name: true } } } },
  risks: { select: { level: true, status: true, aiIncomplete: true } },
  tasks: { select: { assigneeId: true } },
} as const;

function assigneesOf(contract: ScopedContract) {
  return [...new Set([contract.ownerId, ...(contract.tasks?.map((task) => task.assigneeId) ?? [])])];
}

function contractAccess(actor: Actor, contract: ScopedContract, boundary?: string | null, centerWide = false) {
  return accessLevel(actor, {
    id: contract.id,
    ownerId: contract.ownerId,
    departmentId: contract.departmentId,
    legalEntityId: contract.legalEntityId,
    assigneeIds: assigneesOf(contract),
  }, new Date(), boundary, centerWide);
}

export async function currentUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, include: { department: true, legalEntity: true } });
}

export async function listUsers() {
  return prisma.user.findMany({ orderBy: { roleCode: "asc" }, include: { department: true } });
}

export async function workbench(userId: string) {
  const actor = await loadActor(userId);
  const centerWhere = await currentContractWhere();
  const options = await actorAccessOptions(actor.roleCode);
  const tasks = await prisma.approvalTask.findMany({
    where: { assigneeId: userId, status: "PENDING", ...(centerWhere ? { contract: centerWhere } : {}) },
    orderBy: { dueAt: "asc" },
    select: {
      id: true,
      kind: true,
      nodeCode: true,
      nodeName: true,
      status: true,
      dueAt: true,
      contract: { select: taskContractSelect },
    },
  });
  const visibleTasks = tasks.flatMap((task) => {
    const contract = publicContract(actor, task.contract, options.boundary, options.centerWide);
    if (contract.access === "NONE" || !contract.name) return [];
    const board: BoardTask = {
      id: task.id,
      kind: task.kind,
      nodeCode: task.nodeCode,
      nodeName: task.nodeName,
      dueAt: task.dueAt?.toISOString() ?? null,
      contract,
    };
    return [board];
  });
  const owned = await prisma.contract.findMany({
    where: { ownerId: userId, status: { notIn: TERMINAL }, ...(centerWhere || {}) },
  });
  const portfolio = await loadScoped(actor, centerWhere, options.boundary, options.centerWide);
  const portfolioIds = portfolio.map((contract) => contract.id);
  const alerts = await prisma.monitoringAlert.findMany({
    where: centerWhere
      ? { status: "OPEN", contractId: { in: portfolioIds.length ? portfolioIds : ["__none__"] } }
      : { status: "OPEN" },
    include: { counterparty: true },
    take: 6,
  });
  const notifications = await prisma.notificationEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 8 });
  const recent = await prisma.auditEvent.findMany({
    where: centerWhere
      ? {
          OR: [
            { objectId: { in: portfolioIds.length ? portfolioIds : ["__none__"] } },
            { actorId: userId },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 6,
  });
  const done = await prisma.approvalTask.findMany({
    where: { status: "DONE", completedAt: { not: null }, ...(centerWhere ? { contract: centerWhere } : {}) },
    take: 12,
  });
  const cycle = done.length
    ? done.reduce((sum, task) => sum + ((task.completedAt?.getTime() ?? task.createdAt.getTime()) - task.createdAt.getTime()) / 86400000, 0) / done.length
    : 3.6;
  const pendingIds = visibleTasks.map((task) => task.contract.id);
  const highOpen = pendingIds.length
    ? await prisma.riskItem.count({ where: { contractId: { in: pendingIds }, level: "HIGH", status: { in: OPEN_RISK } } })
    : 0;
  const inTransit = portfolio.filter((contract) => !TERMINAL.includes(contract.status));
  let inTransitAmount = 0;
  let fullCount = 0;
  const tierDist = { LT_100K: 0, MID_100K_500K: 0, GE_500K: 0, FRAMEWORK_ORDER: 0 };
  const riskDist = { high: 0, mid: 0, low: 0 };
  let highDecision = 0;
  for (const contract of portfolio) {
    for (const risk of contract.risks) {
      if (risk.level === "HIGH" || risk.level === "BLOCK") riskDist.high += 1;
      else if (risk.level === "MID") riskDist.mid += 1;
      else if (risk.level === "LOW") riskDist.low += 1;
    }
  }
  for (const contract of inTransit) {
    if (contract.access === "FULL") {
      fullCount += 1;
      if (contract.approvalAmount != null) inTransitAmount += contract.approvalAmount;
    }
    if (contract.amountTier === "LT_100K" || contract.amountTier === "MID_100K_500K" || contract.amountTier === "GE_500K") tierDist[contract.amountTier] += 1;
    else tierDist.FRAMEWORK_ORDER += 1;
    if (DECISION_STATUS.includes(contract.status)) {
      highDecision += contract.risks.filter((risk) => (risk.level === "HIGH" || risk.level === "BLOCK") && OPEN_RISK.includes(risk.status)).length;
    }
  }
  const aiOpen = portfolio.reduce(
    (sum, contract) => sum + contract.risks.filter((risk) => risk.aiIncomplete && (risk.status === "PENDING" || risk.status === "IN_PROGRESS")).length,
    0,
  );
  const reads = portfolioIds.length
    ? await prisma.readSession.findMany({ where: { contractId: { in: portfolioIds } } })
    : [];
  const readReady = reads.filter((session) => checkReadGate({ elapsedMs: session.elapsedMs, contextExpanded: session.contextExpanded, requiredMs: DEFAULT_MIN_READ_MS }).ok).length;
  return {
    actor,
    tasks: visibleTasks,
    metrics: {
      pending: visibleTasks.length,
      earliest: visibleTasks[0]?.dueAt ?? null,
      highOpen,
      aiOpen,
      owned: owned.length,
      ownedOverdue: visibleTasks.filter((task) => task.dueAt && new Date(task.dueAt).getTime() < Date.now()).length,
      reminders: alerts.length + owned.filter((c) => c.expiryDate).length,
      cycleDays: Math.round(cycle * 10) / 10,
    },
    cockpit: {
      pending: visibleTasks.length,
      inTransitAmount,
      amountVisible: fullCount > 0,
      inTransitCount: inTransit.length,
      highDecision,
      readRate: reads.length ? readReady / reads.length : null,
      readReady,
      readTotal: reads.length,
      riskDist,
      tierDist,
    },
    alerts,
    notifications,
    recent,
    classes: {
      risk: visibleTasks.filter((t) => t.kind === "COUNTERSIGN" || t.kind === "BUSINESS").length,
      approval: visibleTasks.filter((t) => t.kind === "VOTE").length,
      alert: alerts.length,
    },
  };
}

async function loadScoped(actor: Awaited<ReturnType<typeof loadActor>>, centerWhere: CenterWhere, boundary?: string | null, centerWide = false) {
  const rows = await prisma.contract.findMany({
    where: centerWhere,
    orderBy: { updatedAt: "desc" },
    select: taskContractSelect,
  });
  return rows.flatMap((row) => {
    const access = contractAccess(actor, row, boundary, centerWide);
    if (access === "NONE") return [];
    const redacted = redactContract(access, row);
    return [{ ...row, access, approvalAmount: redacted.approvalAmount ?? null }];
  });
}

function tierLabelOf(amountTier: string | null) {
  if (amountTier === "FRAMEWORK_ORDER") return "框架订单";
  if (!amountTier) return "—";
  return TIER_LABEL[amountTier as keyof typeof TIER_LABEL] || amountTier;
}

function publicContract(actor: Awaited<ReturnType<typeof loadActor>>, contract: {
  id: string;
  ownerId: string;
  departmentId: string;
  legalEntityId: string;
  bodyText?: string;
  approvalAmount: number | null;
  originalAmount: number | null;
  estimatedCap: number | null;
  name: string;
  contractNo: string;
  status: string;
  currentNode: string | null;
  amountTier: string | null;
  urgent: boolean;
  simpleChannel: boolean;
  aiIncomplete: boolean;
  categoryL1: string;
  categoryL2: string;
  owner?: { name: string } | null;
  tasks?: { assigneeId: string }[];
  parties?: { counterparty: { name: string } }[];
  risks?: { level: string; status: string; aiIncomplete: boolean }[];
}, boundary?: string | null, centerWide = false) {
  const access = contractAccess(actor, contract, boundary, centerWide);
  const redacted = redactContract(access, contract);
  return {
    id: contract.id,
    name: access === "NONE" ? "" : contract.name,
    contractNo: contract.contractNo,
    status: contract.status,
    statusLabel: STATUS_LABEL[contract.status as ContractStatus] || contract.status,
    currentNode: contract.currentNode,
    amountTier: contract.amountTier,
    tierLabel: tierLabelOf(contract.amountTier),
    approvalAmount: redacted.approvalAmount ?? null,
    urgent: contract.urgent,
    simpleChannel: contract.simpleChannel,
    aiIncomplete: contract.aiIncomplete,
    categoryL1: contract.categoryL1,
    categoryL2: contract.categoryL2,
    counterparty: contract.parties?.[0]?.counterparty.name || "",
    ownerName: contract.owner?.name || "",
    high: contract.risks?.filter((r) => r.level === "HIGH" || r.level === "BLOCK").length ?? 0,
    mid: contract.risks?.filter((r) => r.level === "MID").length ?? 0,
    low: contract.risks?.filter((r) => r.level === "LOW").length ?? 0,
    access,
  };
}

export async function contractDetail(userId: string, contractId: string) {
  const actor = await loadActor(userId);
  try {
    await enforceContractCenter(userId, contractId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { access: "NONE" as const, scopeDenied: true as const };
    throw error;
  }
  const scope = await contractScope(contractId);
  const options = await actorAccessOptions(actor.roleCode);
  const access = accessLevel(actor, scope, new Date(), options.boundary, options.centerWide);
  if (access === "NONE") return null;
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    include: {
      owner: true,
      department: true,
      legalEntity: true,
      parties: { include: { counterparty: true } },
      fields: { orderBy: { seq: "asc" } },
      clauses: true,
      risks: true,
      packages: { include: { items: true, nonHits: true } },
      instances: { include: { tasks: true, opinions: true } },
      diffs: true,
      exports: true,
      locks: true,
      plans: true,
      finances: true,
      invoices: true,
      scans: true,
      archives: true,
      seals: true,
      printBatches: true,
      reports: true,
      issues: true,
      relationsOut: true,
      relationsIn: true,
      cards: true,
    },
  });
  if (!contract) return null;
  const safe = redactContract(access, contract);
  const session = await prisma.readSession.findUnique({ where: { id: `read_${contractId}_${userId}` } });
  const opinions = contract.instances.flatMap((instance) => instance.opinions);
  const viewerSubmitted = opinions.some((opinion) => opinion.userId === userId);
  const countersignTasks = contract.instances.flatMap((instance) => instance.tasks.filter((task) => task.kind === "COUNTERSIGN"));
  const allCountersignDone = countersignTasks.every((task) => task.status === "DONE");
  return {
    access,
    scopeDenied: false as const,
    contract: {
      ...safe,
      bodyText: access === "FULL" ? contract.bodyText : safe.bodyText,
      statusLabel: STATUS_LABEL[contract.status as ContractStatus] || contract.status,
      tierLabel: contract.amountTier === "FRAMEWORK_ORDER" ? "框架订单" : contract.amountTier ? TIER_LABEL[contract.amountTier as keyof typeof TIER_LABEL] || contract.amountTier : "—",
    },
    session: session ? { elapsedMs: session.elapsedMs, contextExpanded: session.contextExpanded, h5Pulls: session.h5Pulls } : null,
    opinions: opinions.map((opinion) => ({
      ...opinion,
      reason: opinionVisible({
        kind: opinion.kind === "COUNTERSIGN" ? "COUNTERSIGN" : "GROUP",
        viewerId: userId,
        authorId: opinion.userId,
        viewerSubmitted,
        allSubmitted: opinion.kind === "COUNTERSIGN" ? allCountersignDone : viewerSubmitted,
      })
        ? opinion.reason
        : null,
      hidden: !opinionVisible({
        kind: opinion.kind === "COUNTERSIGN" ? "COUNTERSIGN" : "GROUP",
        viewerId: userId,
        authorId: opinion.userId,
        viewerSubmitted,
        allSubmitted: opinion.kind === "COUNTERSIGN" ? allCountersignDone : viewerSubmitted,
      }),
    })),
  };
}

export async function searchContracts(userId: string, q: string) {
  const actor = await loadActor(userId);
  const centerWhere = await currentContractWhere();
  const options = await actorAccessOptions(actor.roleCode);
  const text = {
    OR: [{ name: { contains: q } }, { contractNo: { contains: q } }, { parties: { some: { counterparty: { name: { contains: q } } } } }],
  };
  const rows = await prisma.contract.findMany({
    where: centerWhere ? { AND: [centerWhere, text] } : text,
    select: taskContractSelect,
    take: 30,
  });
  return rows.flatMap((row) => {
    const view = publicContract(actor, row, options.boundary, options.centerWide);
    return view.access === "NONE" || !view.name ? [] : [view];
  });
}

export async function ledger(userId: string) {
  const actor = await loadActor(userId);
  const centerWhere = await currentContractWhere();
  const options = await actorAccessOptions(actor.roleCode);
  const rows = await loadScoped(actor, centerWhere, options.boundary, options.centerWide);
  return rows.map((row) => {
    const view = publicContract(actor, row, options.boundary, options.centerWide);
    return {
      id: view.id,
      contractNo: view.contractNo,
      name: view.name,
      statusLabel: view.statusLabel,
      currentNode: view.currentNode,
      counterparty: view.counterparty,
      tierLabel: view.tierLabel,
      amountTier: view.amountTier,
      approvalAmount: view.approvalAmount,
      access: view.access,
      ownerName: view.ownerName,
      high: view.high,
      mid: view.mid,
      low: view.low,
      urgent: view.urgent,
      categoryL1: view.categoryL1,
      departmentName: "department" in row && row.department && typeof row.department === "object" && "name" in row.department ? String(row.department.name) : "",
    };
  });
}

export async function dashboardBundle(userId: string) {
  const actor = await loadActor(userId);
  const centerWhere = await currentContractWhere();
  const options = await actorAccessOptions(actor.roleCode);
  const contracts = await prisma.contract.findMany({
    where: centerWhere,
    include: { parties: { include: { counterparty: true } }, risks: true, plans: true },
  });
  const visible = contracts.filter(
    (contract) => accessLevel(actor, { ...contract, assigneeIds: [contract.ownerId] }, new Date(), options.boundary, options.centerWide) !== "NONE",
  );
  const visibleIds = visible.map((contract) => contract.id);
  const idFilter = visibleIds.length ? visibleIds : ["__none__"];
  const [risks, signals, rules, candidates, backtests, imports, alerts, audits, configs, handovers, syncs, snapshots] = await Promise.all([
    prisma.riskItem.findMany({ where: { contractId: { in: idFilter } } }),
    prisma.formalitySignal.findMany({ where: { contractId: { in: idFilter } }, orderBy: { createdAt: "desc" } }),
    prisma.ruleDef.findMany({ orderBy: { code: "asc" } }),
    prisma.ruleCandidate.findMany(),
    prisma.ruleBacktest.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.importBatch.findMany({ include: { items: true }, orderBy: { createdAt: "desc" } }),
    prisma.monitoringAlert.findMany({
      where: { OR: [{ contractId: { in: idFilter } }, { counterparty: { parties: { some: { contractId: { in: idFilter } } } } }] },
      include: { counterparty: true },
    }),
    prisma.auditEvent.findMany({
      where: { OR: [{ objectId: { in: idFilter } }, { actorId: userId }] },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.integrationConfig.findMany(),
    prisma.handover.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.orgSyncLog.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.creditSnapshot.findMany({
      where: { OR: [{ contractId: { in: idFilter } }, { counterparty: { parties: { some: { contractId: { in: idFilter } } } } }] },
      include: { counterparty: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const visibleSet = new Set(visibleIds);
  const redact = actor.roleCode === "ROLE-12" && actor.accountKind !== "SUPER_ADMIN";
  const scopedRisks = redact ? risks.map((risk) => ({ ...risk, detail: "【无正文权】", suggestion: null })) : risks;
  const scopedSignals = redact ? signals.map((signal) => ({ ...signal, userName: "已脱敏", note: "" })) : signals;
  const scopedImports = imports
    .map((batch) => ({ ...batch, items: batch.items.filter((item) => !item.contractId || visibleSet.has(item.contractId)) }))
    .filter((batch) => batch.createdBy === userId || batch.items.length > 0 || actor.accountKind === "SUPER_ADMIN");
  const scopedHandovers = handovers.filter((item) => {
    if (actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-11") return true;
    try {
      const ids = JSON.parse(item.contractIds) as unknown;
      return Array.isArray(ids) && ids.every((id) => typeof id === "string" && visibleSet.has(id));
    } catch {
      return false;
    }
  });
  return {
    actor,
    centerWide: options.centerWide,
    contracts: visible,
    risks: scopedRisks,
    signals: scopedSignals,
    rules,
    candidates,
    backtests,
    imports: scopedImports,
    alerts,
    audits,
    configs,
    handovers: scopedHandovers,
    syncs,
    snapshots,
  };
}

export async function cardById(cardId: string) {
  return prisma.dingtalkCard.findUnique({
    where: { id: cardId },
    include: { contract: { include: { parties: { include: { counterparty: true } }, risks: true, diffs: true, instances: { include: { opinions: true, tasks: true } } } } },
  });
}
