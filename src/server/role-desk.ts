import { financeLooksAbnormal, shanghaiDay, shanghaiStart } from "@/domain/six-domains";
import { deskProfile, deskSubject, type DeskMetricSpec } from "@/domain/role-desk";
import { DEFAULT_STAGE_SLA, dwellDays, isOverdue, slaState, stageOf, type SlaState } from "@/domain/flow-sla";
import { prisma } from "./db";

type Actor = {
  id: string;
  roleCode: string;
  accountKind?: string | null;
  departmentId: string;
  legalEntityId: string;
  homeCenterId: string | null;
};

type TaskItem = {
  taskId: string;
  contractId: string;
  contractNo: string;
  title: string;
  stage: string;
  tab: string;
  risk: string;
  sla: { state: string; overDays: number };
  href: string;
  dwellDays: number;
};

export type DeskRow = {
  id: string;
  lens: string;
  title: string;
  meta: string;
  href: string;
};

const CLOSED = new Set(["CLOSED", "REJECTED", "WITHDRAWN", "VOIDED"]);
const DAY = 86400000;

function row(lens: string, id: string, title: string, meta: string, href: string): DeskRow {
  return { id: `${lens}:${id}`, lens, title, meta, href };
}

function expiring(value: string | null | undefined, now: Date) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return false;
  const day = value.slice(0, 10);
  const today = shanghaiDay(now);
  const until = shanghaiDay(new Date(now.getTime() + 30 * DAY));
  return day >= today && day <= until;
}

function money(amount: number | null | undefined) {
  return amount ?? 0;
}

export async function loadRoleDesk(actor: Actor, input: { items: TaskItem[]; slaRate: number | null; panorama: boolean; now?: Date }) {
  const now = input.now || new Date();
  const subject = deskSubject(actor.roleCode, actor.accountKind);
  const profile = deskProfile(subject);
  const rows: DeskRow[] = [];
  const today = shanghaiDay(now);

  if (profile.family === "initiate") {
    const where = actor.roleCode === "ROLE-02"
      ? { OR: [{ departmentId: actor.departmentId }, { ownerId: actor.id }, { tasks: { some: { assigneeId: actor.id } } }] }
      : { ownerId: actor.id };
    const contracts = await prisma.contract.findMany({
      where,
      select: { id: true, contractNo: true, name: true, status: true, expiryDate: true, approvalAmount: true, originalAmount: true, ownerId: true },
    });
    for (const contract of contracts) {
      const live = !CLOSED.has(contract.status);
      const meta = `${contract.contractNo} · ${contract.status}`;
      const href = `/m/03?id=${contract.id}`;
      if (live && contract.status !== "RETURNED" && (actor.roleCode === "ROLE-01" ? contract.ownerId === actor.id : true)) rows.push(row("owned", contract.id, contract.name, meta, href));
      if (contract.status === "RETURNED") rows.push(row("returned", contract.id, contract.name, meta, `/m/02?id=${contract.id}`));
      if (live && expiring(contract.expiryDate, now)) rows.push(row("expiring", contract.id, contract.name, `${meta} · 到期 ${contract.expiryDate}`, href));
    }
  }

  if (profile.family === "review") {
    const todo = input.items.filter((item) => item.tab === "todo" && item.contractId);
    for (const item of todo) {
      rows.push(row("review", item.taskId, item.title, `${item.contractNo} · 停留 ${item.dwellDays} 天`, item.href));
      if (item.risk === "HIGH") rows.push(row("high", item.taskId, item.title, `${item.contractNo} · 高风险未关闭`, item.href));
    }
    const ids = [...new Set(todo.map((item) => item.contractId))];
    if (ids.length) {
      const fields = await prisma.contractField.findMany({ where: { contractId: { in: ids } }, select: { contractId: true, confidence: true, label: true } });
      const lowest = new Map<string, number>();
      for (const field of fields) {
        const current = lowest.get(field.contractId);
        if (current == null || field.confidence < current) lowest.set(field.contractId, field.confidence);
      }
      for (const item of todo) {
        const confidence = lowest.get(item.contractId);
        if (confidence != null && confidence < 0.6) rows.push(row("lowconf", item.taskId, item.title, `${item.contractNo} · 最低置信 ${(confidence * 100).toFixed(0)}%`, item.href));
      }
    }
  }

  if (profile.family === "decision") {
    const todo = input.items.filter((item) => item.tab === "todo" && item.contractId);
    for (const item of todo) {
      rows.push(row("approve", item.taskId, item.title, `${item.contractNo} · ${item.stage}`, item.href));
      if (isOverdue(item.sla.state as SlaState)) rows.push(row("overdue", item.taskId, item.title, `${item.contractNo} · 超期 ${item.sla.overDays} 天`, item.href));
    }
    const entityWide = actor.roleCode === "ROLE-05" || actor.roleCode === "ROLE-10";
    const contracts = await prisma.contract.findMany({
      where: entityWide
        ? { legalEntityId: actor.legalEntityId, status: { notIn: [...CLOSED] } }
        : { id: { in: todo.map((item) => item.contractId).concat("__none__") } },
      select: {
        id: true,
        contractNo: true,
        name: true,
        status: true,
        approvalAmount: true,
        originalAmount: true,
        amountTier: true,
        updatedAt: true,
        tasks: { where: { status: "PENDING" }, select: { id: true, createdAt: true, assigneeId: true }, orderBy: { createdAt: "asc" }, take: 1 },
      },
    });
    for (const contract of contracts) {
      const amount = money(contract.approvalAmount ?? contract.originalAmount);
      const high = contract.amountTier === "GE_500K" || amount >= 500000;
      if (high) rows.push(row("highamount", contract.id, contract.name, `${contract.contractNo} · ${amount}`, `/m/03?id=${contract.id}`));
      if (!entityWide) continue;
      const task = contract.tasks[0];
      if (!task) continue;
      const stage = stageOf(contract.status);
      const stageKey = stage === "terminated" || stage === "other" ? "draft" : stage;
      const dwell = dwellDays(task.createdAt, now);
      const state = slaState(dwell, DEFAULT_STAGE_SLA[stageKey] || 5);
      const mine = todo.some((item) => item.contractId === contract.id);
      if (isOverdue(state) && !mine) rows.push(row("overdue", contract.id, contract.name, `${contract.contractNo} · 停留超 SLA`, `/m/03?id=${contract.id}`));
    }
  }

  if (profile.family === "seal") {
    const assigned = actor.roleCode === "ROLE-08";
    const contracts = await prisma.contract.findMany({
      where: assigned
        ? { status: { in: ["FINAL_LOCKED", "SEALING", "ARCHIVING", "PERFORMING"] }, tasks: { some: { assigneeId: actor.id } } }
        : { legalEntityId: actor.legalEntityId, status: { in: ["FINAL_LOCKED", "SEALING", "ARCHIVING", "PERFORMING"] } },
      select: {
        id: true,
        contractNo: true,
        name: true,
        status: true,
        seals: { select: { id: true } },
        archives: { select: { status: true, due: true } },
        finances: { select: { status: true } },
        issues: { select: { status: true } },
        plans: { select: { due: true, confirmed: true } },
      },
    });
    for (const contract of contracts) {
      const href = `/m/03?id=${contract.id}`;
      const meta = `${contract.contractNo} · ${contract.status}`;
      const pendingSeal = (contract.status === "SEALING" || contract.status === "FINAL_LOCKED") && contract.seals.length === 0;
      const archiveLate = contract.archives.some((archive) => archive.due && archive.due < today && archive.status !== "ACCEPTED") || (contract.status === "ARCHIVING" && contract.archives.length === 0);
      const finance = contract.finances.some((txn) => financeLooksAbnormal(txn.status))
        || contract.issues.some((issue) => !["CLOSED", "DONE"].includes(issue.status))
        || contract.plans.some((plan) => !plan.confirmed && plan.due && plan.due < today);
      if (pendingSeal) rows.push(row("seal", contract.id, contract.name, meta, actor.roleCode === "ROLE-09" ? `/m/10` : `/m/09`));
      if (archiveLate) rows.push(row("archive", contract.id, contract.name, meta, `/m/10`));
      if (finance) rows.push(row("finance", contract.id, contract.name, meta, href));
    }
  }

  if (profile.family === "govern") {
    const centerIds = actor.accountKind === "CENTER_ADMIN"
      ? [...new Set([actor.homeCenterId, ...(await prisma.centerAdminScope.findMany({ where: { userId: actor.id }, select: { centerId: true } })).map((scope) => scope.centerId)].filter((id): id is string => !!id))]
      : [];
    const centerScope = actor.accountKind === "CENTER_ADMIN" ? { centerId: { in: centerIds.length ? centerIds : ["__none__"] } } : {};
    const start = shanghaiStart(now);
    const since = new Date(now.getTime() - 7 * DAY);
    const [rules, routes, perms, denied, audits] = await Promise.all([
      prisma.ruleDef.findMany({ where: { status: "PENDING_REVIEW" }, take: 80, select: { id: true, code: true, question: true } }),
      prisma.routeConfig.findMany({ where: { status: "PENDING_REVIEW" }, take: 80, select: { id: true, label: true, tier: true, minAmount: true } }),
      prisma.auditEvent.findMany({
        where: { createdAt: { gte: since }, ...centerScope, OR: [{ action: "acl.matrix" }, { category: "PERMISSION" }] },
        orderBy: { createdAt: "desc" },
        take: 80,
        select: { id: true, action: true, detail: true, objectType: true, objectId: true },
      }),
      prisma.auditEvent.findMany({
        where: { createdAt: { gte: start }, ...centerScope, OR: [{ category: "DENIED" }, { result: "BLOCKED" }, { action: "ACCESS_DENIED" }] },
        orderBy: { createdAt: "desc" },
        take: 80,
        select: { id: true, action: true, detail: true, objectType: true, objectId: true },
      }),
      prisma.auditEvent.findMany({
        where: { createdAt: { gte: start }, ...centerScope },
        orderBy: { createdAt: "desc" },
        take: 80,
        select: { id: true, action: true, detail: true, objectType: true, objectId: true },
      }),
    ]);
    for (const rule of rules) rows.push(row("dual", rule.id, rule.code, rule.question, "/m/18"));
    for (const route of routes) rows.push(row("dual", route.id, route.label || route.tier, `金额档 ${route.minAmount ?? 0}`, "/m/20"));
    for (const event of perms) rows.push(row("perm", event.id, event.action, event.detail || event.objectId, event.objectType === "contract" ? `/m/03?id=${event.objectId}` : "/m/21"));
    for (const event of denied) rows.push(row("denied", event.id, event.action, event.detail || event.objectId, "/m/25"));
    for (const event of audits) rows.push(row("audit", event.id, event.action, event.detail || event.objectType, "/m/25"));
  }

  const metrics = profile.metrics.map((spec) => decorate(spec, rows, input.slaRate));
  return {
    subject,
    family: profile.family,
    title: profile.title,
    blurb: profile.blurb,
    primary: profile.primary,
    panorama: input.panorama && profile.family === "decision",
    readModules: profile.readModules,
    metrics,
    rows,
  };
}

function decorate(spec: DeskMetricSpec, rows: DeskRow[], slaRate: number | null) {
  if (spec.key === "sla") {
    return { key: spec.key, label: spec.label, hint: spec.hint, lens: spec.lens, alert: false, value: slaRate == null ? "暂无" : `${slaRate}%` };
  }
  const value = rows.filter((item) => item.lens === spec.lens).length;
  return { key: spec.key, label: spec.label, hint: spec.hint, lens: spec.lens, alert: !!spec.alert && value > 0, value };
}
