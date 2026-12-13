import { accessLevel } from "@/domain/permissions";
import { stageOf } from "@/domain/flow-sla";
import { actorAccessOptions, loadActor } from "./access";
import { currentContractWhere } from "./active-scope";
import { prisma } from "./db";

export type DrillTone = "ok" | "warn" | "danger" | "progress" | "muted";

export type DrillMetric = {
  key: string;
  label: string;
  value: number | string;
  hint?: string;
  tone: DrillTone;
  href: string;
  spark?: number[];
};

export type DrillRow = { id: string; title: string; meta: string; href: string };

export type DrillFrame = { title: string; metrics: DrillMetric[]; rows: DrillRow[] };

type Actor = Awaited<ReturnType<typeof loadActor>>;

function href(code: string, patch: Record<string, string | null | undefined>, back?: string) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(patch)) if (value) params.set(key, value);
  if (back) params.set("back", back);
  const qs = params.toString();
  return `/m/${code}${qs ? `?${qs}` : ""}`;
}

const CASE_PAGE: Record<string, string> = {
  "02": "02", "03": "03", "04": "04", "05": "05", "07": "07", "08": "08",
  "09": "09", "10": "10", "11": "11", "12": "12", "14": "03",
};

function caseHref(moduleCode: string, contractId: string) {
  const target = CASE_PAGE[moduleCode] || moduleCode;
  const back = `/m/${moduleCode}?drill=list`;
  if (moduleCode === "15") return `/m/15?case=${contractId}&back=${encodeURIComponent(back)}`;
  return `/m/${target}?id=${contractId}&back=${encodeURIComponent(back)}`;
}

function sparkOf(dates: Date[], now = new Date()) {
  return Array.from({ length: 7 }, (_, index) => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (6 - index));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return dates.filter((date) => date >= start && date < end).length;
  });
}

async function scopedContracts(actor: Actor) {
  const centerWhere = await currentContractWhere();
  const options = await actorAccessOptions(actor.roleCode);
  const rows = await prisma.contract.findMany({
    where: centerWhere,
    orderBy: { updatedAt: "desc" },
    take: 80,
    include: {
      department: { select: { name: true } },
      parties: { include: { counterparty: { select: { name: true } } } },
      risks: { select: { level: true, status: true } },
      fields: { select: { confidence: true } },
      tasks: { select: { assigneeId: true, status: true, kind: true, nodeCode: true, dueAt: true } },
      seals: { select: { id: true } },
      archives: { select: { status: true, due: true } },
      locks: { select: { valid: true } },
      plans: { select: { due: true, confirmed: true, status: true } },
      invoices: { select: { status: true } },
      finances: { select: { direction: true, amount: true } },
      reports: { select: { status: true } },
      printBatches: { select: { status: true } },
    },
  });
  return rows.filter((contract) => accessLevel(actor, {
    id: contract.id,
    ownerId: contract.ownerId,
    departmentId: contract.departmentId,
    legalEntityId: contract.legalEntityId,
    assigneeIds: [...new Set([contract.ownerId, ...contract.tasks.map((task) => task.assigneeId)])],
  }, new Date(), options.boundary, options.centerWide) !== "NONE");
}

type Scoped = Awaited<ReturnType<typeof scopedContracts>>;

function toRows(code: string, contracts: Scoped, drill: string | undefined, actorId: string) {
  const filtered = contracts.filter((contract) => {
    if (drill === "mine") return contract.ownerId === actorId || contract.tasks.some((task) => task.assigneeId === actorId && task.status === "PENDING");
    if (!drill || drill === "list" || drill === "all") return true;
    if (drill === "draft") return ["DRAFT", "FIELD_CONFIRMING", "RETURNED"].includes(contract.status);
    if (drill === "review") return stageOf(contract.status) === "review";
    if (drill === "decide") return stageOf(contract.status) === "decide";
    if (drill === "sign") return stageOf(contract.status) === "sign";
    if (drill === "closed") return contract.status === "CLOSED";
    if (drill === "high") return contract.risks.some((risk) => (risk.level === "HIGH" || risk.level === "BLOCK") && !["RESOLVED", "ACCEPTED"].includes(risk.status));
    if (drill === "lowconf") return contract.fields.some((field) => field.confidence < 0.6);
    return contract.status === drill;
  });
  return filtered.slice(0, 30).map((contract) => ({
    id: contract.id,
    title: contract.name,
    meta: `${contract.contractNo} · ${contract.department.name} · ${contract.parties[0]?.counterparty.name || "无相对方"} · ${contract.status}`,
    href: caseHref(code, contract.id),
  }));
}

export async function loadModuleDrill(userId: string, code: string, drill?: string): Promise<DrillFrame> {
  const actor = await loadActor(userId);
  const base = (key: string, label: string, value: number, tone: DrillTone, dates: Date[] = [], hint?: string): DrillMetric => ({
    key, label, value, tone, hint, href: href(code, { drill: key }), spark: sparkOf(dates),
  });

  if (["02", "03", "04", "05", "07", "08", "09", "10", "11", "12", "14", "15"].includes(code)) {
    const contracts = await scopedContracts(actor);
    const openHigh = (contract: Scoped[number]) => contract.risks.some((risk) => (risk.level === "HIGH" || risk.level === "BLOCK") && !["RESOLVED", "ACCEPTED"].includes(risk.status));
    const dated = (list: Scoped) => list.map((contract) => contract.updatedAt);
    const specs: Record<string, { title: string; metrics: { key: string; label: string; list: Scoped; tone: DrillTone; hint?: string }[] }> = {
      "02": { title: "M-02 发起队列", metrics: [
        { key: "mine", label: "我的草稿", list: contracts.filter((contract) => contract.ownerId === actor.id && stageOf(contract.status) === "draft"), tone: "muted" },
        { key: "draft", label: "待补字段", list: contracts.filter((contract) => contract.fields.some((field) => field.confidence < 0.6)), tone: "warn" },
        { key: "review", label: "已提交审查", list: contracts.filter((contract) => stageOf(contract.status) === "review"), tone: "progress" },
      ] },
      "03": { title: "M-03 我的合同", metrics: [
        { key: "mine", label: "我的在办", list: contracts.filter((contract) => contract.ownerId === actor.id || contract.tasks.some((task) => task.assigneeId === actor.id && task.status === "PENDING")), tone: "progress" },
        { key: "review", label: "待业务审阅", list: contracts.filter((contract) => contract.tasks.some((task) => task.kind === "BUSINESS" && task.status === "PENDING")), tone: "warn" },
        { key: "sign", label: "已定稿", list: contracts.filter((contract) => contract.locks.some((lock) => lock.valid)), tone: "ok" },
      ] },
      "04": { title: "M-04 审查队列", metrics: [
        { key: "mine", label: "待我处置", list: contracts.filter((contract) => contract.tasks.some((task) => task.assigneeId === actor.id && task.status === "PENDING" && task.kind === "COUNTERSIGN")), tone: "progress" },
        { key: "high", label: "高风险未闭环", list: contracts.filter(openHigh), tone: "danger" },
        { key: "review", label: "审查中", list: contracts.filter((contract) => stageOf(contract.status) === "review"), tone: "muted" },
      ] },
      "05": { title: "M-05 待我审批", metrics: [
        { key: "mine", label: "待我投票", list: contracts.filter((contract) => contract.tasks.some((task) => task.assigneeId === actor.id && task.kind === "VOTE" && task.status === "PENDING")), tone: "progress" },
        { key: "decide", label: "审批中", list: contracts.filter((contract) => stageOf(contract.status) === "decide"), tone: "muted" },
        { key: "high", label: "含高风险", list: contracts.filter(openHigh), tone: "warn" },
      ] },
      "07": { title: "M-07 回传比对", metrics: [
        { key: "mine", label: "待登记回传", list: contracts.filter((contract) => ["APPROVED", "FINAL_LOCKED"].includes(contract.status)), tone: "progress" },
        { key: "high", label: "差异未处置", list: contracts.filter(openHigh), tone: "danger" },
        { key: "sign", label: "已进入签署", list: contracts.filter((contract) => stageOf(contract.status) === "sign"), tone: "ok" },
      ] },
      "08": { title: "M-08 清洁版", metrics: [
        { key: "mine", label: "可导出", list: contracts.filter((contract) => ["APPROVED", "FINAL_LOCKED", "COUNTERSIGNING"].includes(contract.status)), tone: "progress" },
        { key: "review", label: "审查中", list: contracts.filter((contract) => stageOf(contract.status) === "review"), tone: "muted" },
        { key: "high", label: "高风险未关", list: contracts.filter(openHigh), tone: "warn" },
      ] },
      "09": { title: "M-09 用印", metrics: [
        { key: "mine", label: "待用印", list: contracts.filter((contract) => contract.status === "FINAL_LOCKED" || (contract.locks.some((lock) => lock.valid) && !contract.seals.length)), tone: "progress" },
        { key: "sign", label: "已用印", list: contracts.filter((contract) => contract.seals.length > 0), tone: "ok" },
        { key: "high", label: "被阻断", list: contracts.filter((contract) => openHigh(contract) && ["FINAL_LOCKED", "SEALING"].includes(contract.status)), tone: "danger", hint: "高风险未闭环不能用印" },
      ] },
      "10": { title: "M-10 归档", metrics: [
        { key: "mine", label: "待回传归档", list: contracts.filter((contract) => ["SEALING", "ARCHIVING"].includes(contract.status) || ["NODE-09", "NODE-10"].includes(contract.currentNode || "")), tone: "progress" },
        { key: "high", label: "归档逾期", list: contracts.filter((contract) => contract.archives.some((archive) => archive.due && archive.due < new Date().toISOString().slice(0, 10) && archive.status !== "ARCHIVED")), tone: "danger" },
        { key: "sign", label: "已归档", list: contracts.filter((contract) => contract.archives.some((archive) => archive.status === "ARCHIVED")), tone: "ok" },
      ] },
      "11": { title: "M-11 履约", metrics: [
        { key: "mine", label: "履约中", list: contracts.filter((contract) => contract.status === "PERFORMING" || stageOf(contract.status) === "sign"), tone: "progress" },
        { key: "high", label: "逾期计划", list: contracts.filter((contract) => contract.plans.some((plan) => !plan.confirmed && plan.due < new Date().toISOString().slice(0, 10))), tone: "danger" },
        { key: "draft", label: "待结清", list: contracts.filter((contract) => contract.status === "PERFORMING"), tone: "warn" },
      ] },
      "12": { title: "M-12 风险报告", metrics: [
        { key: "mine", label: "未关闭", list: contracts.filter((contract) => contract.reports.some((report) => report.status !== "CLOSED")), tone: "warn" },
        { key: "high", label: "高风险合同", list: contracts.filter(openHigh), tone: "danger" },
        { key: "sign", label: "履约中", list: contracts.filter((contract) => contract.status === "PERFORMING"), tone: "muted" },
      ] },
      "14": { title: "M-14 台账", metrics: [
        { key: "all", label: "可见合同", list: contracts, tone: "muted" },
        { key: "mine", label: "我经办", list: contracts.filter((contract) => contract.ownerId === actor.id), tone: "progress" },
        { key: "sign", label: "在档履行", list: contracts.filter((contract) => ["PERFORMING", "ARCHIVING", "SEALING"].includes(contract.status)), tone: "ok" },
      ] },
      "15": { title: "M-15 风险台账", metrics: [
        { key: "high", label: "高风险", list: contracts.filter(openHigh), tone: "danger" },
        { key: "mine", label: "待处置", list: contracts.filter((contract) => contract.risks.some((risk) => ["PENDING", "IN_PROGRESS", "ESCALATED"].includes(risk.status))), tone: "warn" },
        { key: "sign", label: "已关闭项合同", list: contracts.filter((contract) => contract.risks.some((risk) => risk.status === "RESOLVED")), tone: "ok" },
      ] },
    };
    const spec = specs[code];
    return {
      title: spec.title,
      metrics: spec.metrics.map((metric) => base(metric.key, metric.label, metric.list.length, metric.tone, dated(metric.list), metric.hint)),
      rows: toRows(code, contracts, drill, actor.id),
    };
  }

  if (code === "06") {
    const cardWhere = actor.accountKind === "SUPER_ADMIN" ? {} : actor.roleCode === "ROLE-10" ? { contract: { legalEntityId: actor.legalEntityId } } : { userId: actor.id };
    const cards = await prisma.dingtalkCard.findMany({ where: cardWhere, orderBy: { createdAt: "desc" }, take: 30, include: { contract: { select: { name: true, contractNo: true } } } });
    const open = cards.filter((card) => card.status === "OPEN" || card.status === "NEED_H5");
    return {
      title: "M-06 钉钉决策卡",
      metrics: [
        base("open", "待处理卡片", open.length, "progress"),
        { key: "all", label: "全部卡片", value: cards.length, tone: "muted", href: href(code, { drill: "all" }) },
      ],
      rows: (drill === "open" ? open : cards).map((card) => ({
        id: card.id,
        title: card.contract.name,
        meta: `${card.contract.contractNo} · ${card.status}`,
        href: `/mobile/dingtalk/${card.id}`,
      })),
    };
  }

  if (code === "13") {
    const owned = await scopedContracts(actor);
    const ids = owned.map((contract) => contract.id);
    const idFilter = ids.length ? ids : ["__none__"];
    const [alerts, parties] = await Promise.all([
      prisma.monitoringAlert.findMany({
        where: { OR: [{ contractId: { in: idFilter } }, { counterparty: { parties: { some: { contractId: { in: idFilter } } } } }] },
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { counterparty: true },
      }),
      prisma.counterparty.count({ where: { parties: { some: { contractId: { in: idFilter } } } } }),
    ]);
    const open = alerts.filter((alert) => alert.status === "OPEN" || alert.status === "ACKED");
    return {
      title: "M-13 相对方资信",
      metrics: [
        { key: "open", label: "未关闭告警", value: open.length, tone: open.length ? "danger" : "ok", href: href(code, { drill: "open" }) },
        { key: "all", label: "告警记录", value: alerts.length, tone: "muted", href: href(code, { drill: "all" }) },
        { key: "parties", label: "相对方", value: parties, tone: "muted", href: href(code, { drill: "all" }) },
      ],
      rows: (drill === "open" ? open : alerts).map((alert) => ({
        id: alert.id,
        title: alert.title,
        meta: `${alert.counterparty.name} · ${alert.level} · ${alert.status}`,
        href: alert.contractId ? caseHref(code, alert.contractId) : href(code, { drill: "all", case: alert.id }),
      })),
    };
  }

  if (code === "16") {
    const contracts = await scopedContracts(actor);
    const groups = new Map<string, number>();
    for (const contract of contracts) groups.set(contract.department.name, (groups.get(contract.department.name) || 0) + 1);
    const metrics = [...groups.entries()].slice(0, 6).map(([name, value]) => ({
      key: name, label: name, value, tone: "progress" as const, href: href(code, { drill: name }),
    }));
    return {
      title: "M-16 经营效率",
      metrics: metrics.length ? metrics : [{ key: "empty", label: "在途合同", value: 0, tone: "muted", href: href(code, { drill: "all" }) }],
      rows: toRows(code, drill && drill !== "all" && drill !== "list" ? contracts.filter((contract) => contract.department.name === drill) : contracts, "all", actor.id),
    };
  }

  if (code === "17") {
    const owned = await scopedContracts(actor);
    const idFilter = owned.length ? owned.map((contract) => contract.id) : ["__none__"];
    const signals = await prisma.formalitySignal.findMany({ where: { contractId: { in: idFilter } }, orderBy: { createdAt: "desc" }, take: 40 });
    const hot = signals.filter((signal) => signal.indexScore > 0.45);
    return {
      title: "M-17 形式化监控",
      metrics: [
        { key: "hot", label: "异常信号", value: hot.length, tone: hot.length ? "warn" : "ok", href: href(code, { drill: "hot" }) },
        { key: "all", label: "全部信号", value: signals.length, tone: "muted", href: href(code, { drill: "all" }) },
      ],
      rows: (drill === "hot" ? hot : signals).map((signal) => ({
        id: signal.id,
        title: signal.userName,
        meta: `指数 ${signal.indexScore.toFixed(2)} · ${signal.note || "无备注"}`,
        href: `/m/17?user=${signal.userId}&back=${encodeURIComponent(`/m/17?drill=${drill || "all"}`)}`,
      })),
    };
  }

  if (code === "18" || code === "19") {
    const [rules, candidates] = await Promise.all([
      prisma.ruleDef.findMany({ orderBy: { code: "asc" } }),
      prisma.ruleCandidate.findMany({ take: 40 }),
    ]);
    const pending = rules.filter((rule) => rule.status !== "PUBLISHED");
    return {
      title: code === "18" ? "M-18 规则库" : "M-19 规则学习",
      metrics: [
        { key: "pending", label: "待复核 / 草稿", value: pending.length, tone: "warn", href: href(code, { drill: "pending" }) },
        { key: "published", label: "已发布", value: rules.filter((rule) => rule.status === "PUBLISHED").length, tone: "ok", href: href(code, { drill: "published" }) },
        { key: "pool", label: "误报候选", value: candidates.length, tone: "progress", href: href("19", { drill: "pool" }) },
      ],
      rows: code === "19" || drill === "pool"
        ? candidates.map((item) => ({ id: item.id, title: item.title, meta: `${item.cluster} · 支持 ${item.support} · ${item.status}`, href: href("19", { drill: "pool", case: item.id }) }))
        : (drill === "published" ? rules.filter((rule) => rule.status === "PUBLISHED") : drill === "pending" ? pending : rules).map((rule) => ({
          id: rule.id,
          title: `${rule.code} ${rule.question}`,
          meta: `v${rule.version} · ${rule.status} · ${rule.action}`,
          href: href(code, { drill: drill || "all", case: rule.id }),
        })),
    };
  }

  if (code === "20") {
    const routes = await prisma.routeConfig.findMany({ orderBy: { minAmount: "asc" } });
    return {
      title: "M-20 路由配置",
      metrics: [
        { key: "draft", label: "草稿", value: routes.filter((row) => row.status === "DRAFT").length, tone: "muted", href: href(code, { drill: "DRAFT" }) },
        { key: "review", label: "待复核", value: routes.filter((row) => row.status === "PENDING_REVIEW").length, tone: "warn", href: href(code, { drill: "PENDING_REVIEW" }) },
        { key: "live", label: "已发布", value: routes.filter((row) => row.status === "PUBLISHED").length, tone: "ok", href: href(code, { drill: "PUBLISHED" }) },
      ],
      rows: routes.filter((row) => !drill || drill === "all" || drill === "list" || row.status === drill).map((row) => ({
        id: row.id,
        title: row.label || row.tier,
        meta: `${row.line} · ${row.minAmount ?? "—"}–${row.maxAmount ?? "不限"} · ${row.days ?? "—"} 天 · ${row.status}`,
        href: href(code, { drill: row.status, case: row.id }),
      })),
    };
  }

  if (code === "21") {
    const users = await prisma.user.findMany({ where: { active: true }, include: { department: true }, orderBy: { roleCode: "asc" } });
    const roles = new Map<string, number>();
    for (const user of users) roles.set(user.roleCode, (roles.get(user.roleCode) || 0) + 1);
    return {
      title: "M-21 组织权限",
      metrics: [...roles.entries()].slice(0, 8).map(([role, value]) => ({
        key: role, label: role, value, tone: "muted" as const, href: href(code, { drill: role }),
      })),
      rows: users.filter((user) => !drill || drill === "all" || drill === "list" || user.roleCode === drill).slice(0, 40).map((user) => ({
        id: user.id,
        title: user.name,
        meta: `${user.roleCode} · ${user.accountKind} · ${user.department.name} · ${user.title}`,
        href: href(code, { drill: user.roleCode, case: user.id }),
      })),
    };
  }

  if (code === "22") {
    const fields = await prisma.whitelistField.findMany();
    return {
      title: "M-22 白名单字典",
      metrics: [{ key: "all", label: "可改字段", value: fields.length, tone: "muted", href: href(code, { drill: "all" }) }],
      rows: fields.map((field) => ({ id: field.id, title: field.label, meta: field.fieldKey, href: href(code, { drill: "all", case: field.id }) })),
    };
  }

  if (code === "23") {
    const batches = await prisma.importBatch.findMany({ include: { items: true }, orderBy: { createdAt: "desc" } });
    return {
      title: "M-23 历史导入",
      metrics: [
        { key: "all", label: "批次", value: batches.length, tone: "muted", href: href(code, { drill: "all" }) },
        { key: "pending", label: "待确认条目", value: batches.reduce((sum, batch) => sum + batch.items.filter((item) => item.status === "PENDING").length, 0), tone: "warn", href: href(code, { drill: "pending" }) },
      ],
      rows: batches.flatMap((batch) => batch.items.filter((item) => drill !== "pending" || item.status === "PENDING").map((item) => ({
        id: item.id,
        title: item.name,
        meta: `${batch.name} · ${item.counterparty} · ${item.status}`,
        href: item.contractId ? caseHref(code, item.contractId) : href(code, { drill: "all", case: item.id }),
      }))).slice(0, 40),
    };
  }

  if (code === "24") {
    const rows = await prisma.handover.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
    return {
      title: "M-24 人员交接",
      metrics: [{ key: "all", label: "交接记录", value: rows.length, tone: "muted", href: href(code, { drill: "all" }) }],
      rows: rows.map((row) => ({
        id: row.id,
        title: `${row.fromId} → ${row.toId}`,
        meta: `${row.status} · ${row.reason || "无原因"}`,
        href: href(code, { drill: "all", case: row.id }),
      })),
    };
  }

  const since = new Date();
  since.setHours(0, 0, 0, 0);
  const owned = await scopedContracts(actor);
  const idFilter = owned.length ? owned.map((contract) => contract.id) : ["__none__"];
  const today = await prisma.auditEvent.findMany({
    where: { createdAt: { gte: since }, OR: [{ objectId: { in: idFilter } }, { actorId: actor.id }] },
    select: { category: true, result: true, action: true },
  });
  return {
    title: "M-25 操作审计日志",
    metrics: [
      { key: "today", label: "今日操作", value: today.length, tone: "muted", href: "/m/25" },
      { key: "denied", label: "越权拦截", value: today.filter((row) => row.result === "BLOCKED" || row.category === "DENIED").length, tone: "danger", href: "/m/25?result=BLOCKED" },
      { key: "perm", label: "权限变更", value: today.filter((row) => row.category === "PERMISSION" || row.action === "acl.matrix").length, tone: "warn", href: "/m/25?categories=PERMISSION" },
    ],
    rows: [],
  };
}
