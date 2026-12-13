import { accessLevel, redactContract } from "@/domain/permissions";
import { opinionVisible } from "@/domain/vote";
import { STATUS_LABEL, TIER_LABEL, type ContractStatus } from "@/domain/catalog";
import { loadActor, contractScope } from "./access";
import { prisma } from "./db";

export async function currentUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, include: { department: true, legalEntity: true } });
}

export async function listUsers() {
  return prisma.user.findMany({ orderBy: { roleCode: "asc" }, include: { department: true } });
}

export async function workbench(userId: string) {
  const actor = await loadActor(userId);
  const tasks = await prisma.approvalTask.findMany({
    where: { assigneeId: userId, status: "PENDING" },
    include: { contract: { include: { parties: { include: { counterparty: true } }, risks: true } } },
    orderBy: { dueAt: "asc" },
  });
  const owned = await prisma.contract.findMany({ where: { ownerId: userId, status: { notIn: ["CLOSED", "VOIDED", "WITHDRAWN", "REJECTED"] } } });
  const alerts = await prisma.monitoringAlert.findMany({ where: { status: "OPEN" }, include: { counterparty: true }, take: 6 });
  const notifications = await prisma.notificationEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 8 });
  const recent = await prisma.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 6 });
  const done = await prisma.approvalTask.findMany({ where: { status: "DONE", completedAt: { not: null } }, take: 12 });
  const cycle = done.length
    ? done.reduce((sum, task) => sum + ((task.completedAt?.getTime() ?? task.createdAt.getTime()) - task.createdAt.getTime()) / 86400000, 0) / done.length
    : 3.6;
  const pendingIds = tasks.map((task) => task.contractId);
  const highOpen = pendingIds.length
    ? await prisma.riskItem.count({ where: { contractId: { in: pendingIds }, level: "HIGH", status: { in: ["PENDING", "IN_PROGRESS", "ACCEPTED", "EXPOSURE_RETAINED"] } } })
    : 0;
  const aiOpen = await prisma.riskItem.count({ where: { aiIncomplete: true, status: { in: ["PENDING", "IN_PROGRESS"] } } });
  return {
    actor,
    tasks: tasks.map((task) => ({
      ...serializeTask(task),
      contract: publicContract(actor, task.contract),
    })),
    metrics: {
      pending: tasks.length,
      earliest: tasks[0]?.dueAt?.toISOString() ?? null,
      highOpen,
      aiOpen,
      owned: owned.length,
      ownedOverdue: tasks.filter((task) => task.dueAt && task.dueAt.getTime() < Date.now()).length,
      reminders: alerts.length + owned.filter((c) => c.expiryDate).length,
      cycleDays: Math.round(cycle * 10) / 10,
    },
    alerts,
    notifications,
    recent,
    classes: {
      risk: tasks.filter((t) => t.kind === "COUNTERSIGN" || t.kind === "BUSINESS").length,
      approval: tasks.filter((t) => t.kind === "VOTE").length,
      alert: alerts.length,
    },
  };
}

function serializeTask<T extends { dueAt: Date | null; createdAt: Date; completedAt: Date | null }>(task: T) {
  return { ...task, dueAt: task.dueAt?.toISOString() ?? null, createdAt: task.createdAt.toISOString(), completedAt: task.completedAt?.toISOString() ?? null };
}

function publicContract(actor: Awaited<ReturnType<typeof loadActor>>, contract: {
  id: string;
  ownerId: string;
  departmentId: string;
  legalEntityId: string;
  bodyText: string;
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
  parties?: { counterparty: { name: string } }[];
  risks?: { level: string; status: string; aiIncomplete: boolean }[];
}) {
  const access = accessLevel(actor, {
    id: contract.id,
    ownerId: contract.ownerId,
    departmentId: contract.departmentId,
    legalEntityId: contract.legalEntityId,
    assigneeIds: [contract.ownerId],
  });
  const redacted = redactContract(access, contract);
  return {
    id: contract.id,
    name: access === "NONE" ? "无权限" : contract.name,
    contractNo: contract.contractNo,
    status: contract.status,
    statusLabel: STATUS_LABEL[contract.status as ContractStatus] || contract.status,
    currentNode: contract.currentNode,
    amountTier: contract.amountTier,
    tierLabel: contract.amountTier === "FRAMEWORK_ORDER" ? "框架订单" : contract.amountTier ? TIER_LABEL[contract.amountTier as keyof typeof TIER_LABEL] || contract.amountTier : "—",
    approvalAmount: redacted.approvalAmount,
    urgent: contract.urgent,
    simpleChannel: contract.simpleChannel,
    aiIncomplete: contract.aiIncomplete,
    categoryL1: contract.categoryL1,
    categoryL2: contract.categoryL2,
    counterparty: contract.parties?.[0]?.counterparty.name || "",
    high: contract.risks?.filter((r) => r.level === "HIGH").length ?? 0,
    mid: contract.risks?.filter((r) => r.level === "MID").length ?? 0,
    low: contract.risks?.filter((r) => r.level === "LOW").length ?? 0,
    access,
  };
}

export async function contractDetail(userId: string, contractId: string) {
  const actor = await loadActor(userId);
  const scope = await contractScope(contractId);
  const access = accessLevel(actor, scope);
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
  const rows = await prisma.contract.findMany({
    where: {
      OR: [{ name: { contains: q } }, { contractNo: { contains: q } }, { parties: { some: { counterparty: { name: { contains: q } } } } }],
    },
    include: { parties: { include: { counterparty: true } }, risks: true },
    take: 30,
  });
  return rows
    .map((row) => publicContract(actor, row))
    .filter((row) => row.access !== "NONE");
}

export async function dashboardBundle(userId: string) {
  const actor = await loadActor(userId);
  const [contracts, risks, signals, rules, candidates, backtests, imports, alerts, audits, configs, handovers, syncs, snapshots] = await Promise.all([
    prisma.contract.findMany({ include: { parties: { include: { counterparty: true } }, risks: true, plans: true } }),
    prisma.riskItem.findMany(),
    prisma.formalitySignal.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.ruleDef.findMany({ orderBy: { code: "asc" } }),
    prisma.ruleCandidate.findMany(),
    prisma.ruleBacktest.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.importBatch.findMany({ include: { items: true }, orderBy: { createdAt: "desc" } }),
    prisma.monitoringAlert.findMany({ include: { counterparty: true } }),
    prisma.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.integrationConfig.findMany(),
    prisma.handover.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.orgSyncLog.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.creditSnapshot.findMany({ include: { counterparty: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const visible = contracts.filter((contract) => accessLevel(actor, { ...contract, assigneeIds: [contract.ownerId] }) !== "NONE");
  return { actor, contracts: visible, risks, signals, rules, candidates, backtests, imports, alerts, audits, configs, handovers, syncs, snapshots };
}

export async function cardById(cardId: string) {
  return prisma.dingtalkCard.findUnique({
    where: { id: cardId },
    include: { contract: { include: { parties: { include: { counterparty: true } }, risks: true, diffs: true, instances: { include: { opinions: true, tasks: true } } } } },
  });
}
