import { stageOf } from "@/domain/flow-sla";
import { loadActor } from "./access";
import { prisma } from "./db";

export type DrillTone = "ok" | "warn" | "danger" | "progress" | "muted";

export type DrillMetric = {
  key: string;
  label: string;
  value: number | string;
  hint?: string;
  tone: DrillTone;
  href: string;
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

function caseHref(moduleCode: string, contractId: string) {
  const target = moduleCode === "04" ? "04" : moduleCode === "05" ? "05" : moduleCode === "11" ? "11" : "03";
  return `/m/${target}?id=${contractId}&back=${encodeURIComponent(`/m/${moduleCode}?drill=list`)}`;
}

async function scopedContracts(actor: Actor) {
  const where = actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-10"
    ? {}
    : actor.accountKind === "CENTER_ADMIN"
      ? { centerId: actor.homeCenterId || "__none__" }
      : actor.roleCode === "ROLE-02"
        ? { departmentId: actor.departmentId }
        : actor.roleCode === "ROLE-04" || actor.roleCode === "ROLE-05" || actor.roleCode === "ROLE-09"
          ? { legalEntityId: actor.legalEntityId }
          : { OR: [{ ownerId: actor.id }, { tasks: { some: { assigneeId: actor.id } } }] };
  return prisma.contract.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 60,
    include: {
      department: { select: { name: true } },
      parties: { include: { counterparty: { select: { name: true } } } },
      risks: { select: { level: true, status: true } },
      fields: { select: { confidence: true } },
    },
  });
}

function toRows(code: string, contracts: Awaited<ReturnType<typeof scopedContracts>>, drill?: string) {
  const filtered = contracts.filter((contract) => {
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
  const base = (key: string, label: string, value: number, tone: DrillTone, hint?: string): DrillMetric => ({
    key, label, value, tone, hint, href: href(code, { drill: key }),
  });

  if (["02", "03", "04", "05", "07", "08", "09", "10", "11", "12", "14", "15"].includes(code)) {
    const contracts = await scopedContracts(actor);
    const low = contracts.filter((contract) => contract.fields.some((field) => field.confidence < 0.6)).length;
    const high = contracts.filter((contract) => contract.risks.some((risk) => risk.level === "HIGH" || risk.level === "BLOCK")).length;
    const metrics: DrillMetric[] = [
      base("draft", "起草 / 退回", contracts.filter((contract) => stageOf(contract.status) === "draft").length, "muted"),
      base("review", "审查中", contracts.filter((contract) => stageOf(contract.status) === "review").length, "progress"),
      base("decide", "审批中", contracts.filter((contract) => stageOf(contract.status) === "decide").length, "progress"),
      base("sign", "签署与履约", contracts.filter((contract) => stageOf(contract.status) === "sign").length, "progress"),
      base("high", "高风险未闭环", high, high ? "danger" : "ok", "点进个案看命中依据"),
      base("lowconf", "低置信字段合同", low, low ? "warn" : "muted"),
    ];
    return { title: `M-${code} 下钻`, metrics, rows: toRows(code, contracts, drill) };
  }

  if (code === "06") {
    const cards = await prisma.dingtalkCard.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { contract: { select: { name: true, contractNo: true } } } });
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
    const [alerts, parties] = await Promise.all([
      prisma.monitoringAlert.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { counterparty: true } }),
      prisma.counterparty.count(),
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
      rows: toRows(code, drill && drill !== "all" && drill !== "list" ? contracts.filter((contract) => contract.department.name === drill) : contracts, "all"),
    };
  }

  if (code === "17") {
    const signals = await prisma.formalitySignal.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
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
        href: caseHref(code, signal.contractId),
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
  const today = await prisma.auditEvent.findMany({ where: { createdAt: { gte: since } }, select: { category: true, result: true, action: true } });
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
