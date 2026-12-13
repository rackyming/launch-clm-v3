import { accessLevel, redactContract } from "@/domain/permissions";
import { opinionVisible } from "@/domain/vote";
import { STATUS_LABEL, TIER_LABEL, type ContractStatus } from "@/domain/catalog";
import { currentContractWhere } from "./active-scope";
import { actorAccessOptions, enforceContractCenter, loadActor, contractScope } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";

export async function currentUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, include: { department: true, legalEntity: true } });
}

export async function listUsers() {
  return prisma.user.findMany({ orderBy: { roleCode: "asc" }, include: { department: true } });
}

async function present(actor: Awaited<ReturnType<typeof loadActor>>, contract: Parameters<typeof publicContract>[1]) {
  const options = await actorAccessOptions(actor.roleCode);
  return publicContract(actor, contract, options.boundary, options.centerWide);
}

export async function workbench(userId: string) {
  const actor = await loadActor(userId);
  const centerWhere = await currentContractWhere();
  const tasks = await prisma.approvalTask.findMany({
    where: { assigneeId: userId, status: "PENDING", ...(centerWhere ? { contract: centerWhere } : {}) },
    include: { contract: { include: { parties: { include: { counterparty: true } }, risks: true } } },
    orderBy: { dueAt: "asc" },
  });
  const owned = await prisma.contract.findMany({
    where: { ownerId: userId, status: { notIn: ["CLOSED", "VOIDED", "WITHDRAWN", "REJECTED"] }, ...(centerWhere || {}) },
  });
  const visibleIds = centerWhere ? (await prisma.contract.findMany({ where: centerWhere, select: { id: true } })).map((row) => row.id) : null;
  const alerts = await prisma.monitoringAlert.findMany({
    where: visibleIds ? { status: "OPEN", contractId: { in: visibleIds.length ? visibleIds : ["__none__"] } } : { status: "OPEN" },
    include: { counterparty: true },
    take: 6,
  });
  const notifications = await prisma.notificationEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 8 });
  const recent = await prisma.auditEvent.findMany({
    where: visibleIds
      ? {
          OR: [
            { objectId: { in: visibleIds.length ? visibleIds : ["__none__"] } },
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
  const pendingIds = tasks.map((task) => task.contractId);
  const highOpen = pendingIds.length
    ? await prisma.riskItem.count({ where: { contractId: { in: pendingIds }, level: "HIGH", status: { in: ["PENDING", "IN_PROGRESS", "ACCEPTED", "EXPOSURE_RETAINED"] } } })
    : 0;
  const aiOpen = await prisma.riskItem.count({
    where: { aiIncomplete: true, status: { in: ["PENDING", "IN_PROGRESS"] }, ...(centerWhere ? { contract: centerWhere } : {}) },
  });
  return {
    actor,
    tasks: await Promise.all(tasks.map(async (task) => ({
      ...serializeTask(task),
      contract: await present(actor, task.contract),
    }))),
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
}, boundary?: string | null, centerWide = false) {
  const access = accessLevel(actor, {
    id: contract.id,
    ownerId: contract.ownerId,
    departmentId: contract.departmentId,
    legalEntityId: contract.legalEntityId,
    assigneeIds: [contract.ownerId],
  }, new Date(), boundary, centerWide);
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
  const text = {
    OR: [{ name: { contains: q } }, { contractNo: { contains: q } }, { parties: { some: { counterparty: { name: { contains: q } } } } }],
  };
  const rows = await prisma.contract.findMany({
    where: centerWhere ? { AND: [centerWhere, text] } : text,
    include: { parties: { include: { counterparty: true } }, risks: true },
    take: 30,
  });
  const options = await actorAccessOptions(actor.roleCode);
  return rows.map((row) => publicContract(actor, row, options.boundary, options.centerWide)).filter((row) => row.access !== "NONE");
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
    centerWhere ? prisma.riskItem.findMany({ where: { contractId: { in: idFilter } } }) : prisma.riskItem.findMany(),
    centerWhere
      ? prisma.formalitySignal.findMany({ where: { contractId: { in: idFilter } }, orderBy: { createdAt: "desc" } })
      : prisma.formalitySignal.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.ruleDef.findMany({ orderBy: { code: "asc" } }),
    prisma.ruleCandidate.findMany(),
    prisma.ruleBacktest.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.importBatch.findMany({ include: { items: true }, orderBy: { createdAt: "desc" } }),
    centerWhere
      ? prisma.monitoringAlert.findMany({ where: { contractId: { in: idFilter } }, include: { counterparty: true } })
      : prisma.monitoringAlert.findMany({ include: { counterparty: true } }),
    centerWhere
      ? prisma.auditEvent.findMany({
          where: {
            OR: [{ objectId: { in: idFilter } }, { actorId: userId }],
          },
          orderBy: { createdAt: "desc" },
          take: 40,
        })
      : prisma.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    prisma.integrationConfig.findMany(),
    prisma.handover.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.orgSyncLog.findMany({ orderBy: { createdAt: "desc" } }),
    centerWhere
      ? prisma.creditSnapshot.findMany({ where: { contractId: { in: idFilter } }, include: { counterparty: true }, orderBy: { createdAt: "desc" } })
      : prisma.creditSnapshot.findMany({ include: { counterparty: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const visibleSet = new Set(visibleIds);
  const scopedImports = centerWhere
    ? imports
        .map((batch) => ({ ...batch, items: batch.items.filter((item) => !item.contractId || visibleSet.has(item.contractId)) }))
        .filter((batch) => batch.createdBy === userId || batch.items.length > 0)
    : imports;
  const scopedHandovers = centerWhere
    ? handovers.filter((item) => {
        try {
          const ids = JSON.parse(item.contractIds) as unknown;
          return Array.isArray(ids) && ids.every((id) => typeof id === "string" && visibleSet.has(id));
        } catch {
          return false;
        }
      })
    : handovers;
  return {
    actor,
    centerWide: options.centerWide,
    contracts: visible,
    risks,
    signals,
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
