import type { RoutePlan } from "@/domain/route";
import { audit, loadActor } from "./access";
import { prisma } from "./db";
import { rid } from "./audit";
import { ApiError } from "./http";

function assertWriter(actor: { roleCode: string; accountKind?: string | null }) {
  if (actor.accountKind === "SUPER_ADMIN" || actor.roleCode === "ROLE-11") return;
  throw new ApiError("ERR-AUTH-003", 403);
}

export async function listRules() {
  return prisma.ruleDef.findMany({ orderBy: { code: "asc" } });
}

export async function saveRule(userId: string, input: { code: string; question: string; action: "BLOCK" | "WARN"; dsl?: string; id?: string }) {
  const actor = await loadActor(userId);
  assertWriter(actor);
  if (!input.code || !input.question) throw new ApiError("ERR-RULE-001", 422, "规则编号与问题必填");
  if (input.id) {
    const current = await prisma.ruleDef.findUnique({ where: { id: input.id } });
    if (!current) throw new ApiError("ERR-RULE-001", 404, "规则不存在");
    const saved = await prisma.ruleDef.update({
      where: { id: input.id },
      data: { question: input.question, action: input.action, dsl: input.dsl || current.dsl, status: "DRAFT", draftedBy: current.draftedBy || actor.id },
    });
    await audit(actor.id, "rule.review", "rule", saved.code, "保存草稿");
    return saved;
  }
  const saved = await prisma.ruleDef.create({
    data: {
      id: rid("rule"),
      code: input.code,
      dimension: "自定义",
      question: input.question,
      action: input.action,
      execType: "EXACT",
      node: "NODE-02",
      ownerRole: "ROLE-04",
      degrade: "人工复核",
      enabled: false,
      status: "DRAFT",
      version: 1,
      dsl: input.dsl || `rule ${input.code}`,
      draftedBy: actor.id,
      submittedBy: actor.id,
      pendingEnabled: true,
    },
  });
  await audit(actor.id, "rule.review", "rule", saved.code, "新增草稿");
  return saved;
}

export async function toggleRule(userId: string, code: string, enabled: boolean) {
  const actor = await loadActor(userId);
  assertWriter(actor);
  const rule = await prisma.ruleDef.findUnique({ where: { code } });
  if (!rule) throw new ApiError("ERR-RULE-001", 404, "规则不存在");
  if (rule.action === "BLOCK" && !enabled) throw new ApiError("ERR-RULE-003", 400, "BLOCK 级规则不可关闭");
  const saved = await prisma.ruleDef.update({
    where: { id: rule.id },
    data: { pendingEnabled: enabled, status: "DRAFT", draftedBy: rule.draftedBy || actor.id },
  });
  return saved;
}

export async function submitRuleReview(userId: string, code: string) {
  const actor = await loadActor(userId);
  assertWriter(actor);
  const rule = await prisma.ruleDef.findUnique({ where: { code } });
  if (!rule) throw new ApiError("ERR-RULE-001", 404, "规则不存在");
  return prisma.ruleDef.update({
    where: { id: rule.id },
    data: { status: "PENDING_REVIEW", draftedBy: rule.draftedBy || actor.id, submittedBy: actor.id },
  });
}

export function validateBands(bands: { minAmount: number; maxAmount: number | null }[]) {
  const sorted = [...bands].sort((a, b) => a.minAmount - b.minAmount);
  if (!sorted.length) return "至少配置一档";
  if (sorted[0].minAmount !== 0) return "金额档必须从 0 开始";
  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index];
    const next = sorted[index + 1];
    if (current.maxAmount != null && current.maxAmount <= current.minAmount) return "区间上限必须大于下限";
    if (!next && current.maxAmount != null) return "最后一档必须不封顶";
    if (next && current.maxAmount !== next.minAmount) return "区间必须连续且不重叠";
  }
  return "";
}

export async function listRoutes() {
  return prisma.routeConfig.findMany({ orderBy: { minAmount: "asc" } });
}

export async function saveRouteDraft(userId: string, bands: { minAmount: number; maxAmount: number | null; label: string; nodes: string[]; days: number }[]) {
  const actor = await loadActor(userId);
  assertWriter(actor);
  const problem = validateBands(bands);
  if (problem) throw new ApiError("ERR-ROUTE-001", 422, problem);
  await prisma.routeConfig.deleteMany({ where: { line: "AMOUNT", status: "DRAFT" } });
  const version = ((await prisma.routeConfig.aggregate({ where: { line: "AMOUNT" }, _max: { version: true } }))._max.version || 0) + 1;
  for (const band of bands) {
    await prisma.routeConfig.create({
      data: {
        id: rid("rt"),
        line: "AMOUNT",
        tier: band.label,
        nodesJson: JSON.stringify(band.nodes),
        status: "DRAFT",
        version,
        minAmount: band.minAmount,
        maxAmount: band.maxAmount,
        days: band.days,
        label: band.label,
        draftedBy: actor.id,
        submittedBy: actor.id,
      },
    });
  }
  await audit(actor.id, "config.save", "route", "AMOUNT", "保存金额档草稿");
  return { version, count: bands.length };
}

export async function submitRouteReview(userId: string) {
  const actor = await loadActor(userId);
  assertWriter(actor);
  const drafts = await prisma.routeConfig.findMany({ where: { line: "AMOUNT", status: "DRAFT" } });
  if (!drafts.length) throw new ApiError("ERR-ROUTE-001", 400, "没有待提交的金额档草稿");
  await prisma.routeConfig.updateMany({ where: { line: "AMOUNT", status: "DRAFT" }, data: { status: "PENDING_REVIEW", submittedBy: actor.id, draftedBy: actor.id } });
  return { submitted: drafts.length };
}

export async function reviewRoutes(userId: string, decision: "APPROVE" | "REJECT") {
  const actor = await loadActor(userId);
  if (actor.accountKind !== "SUPER_ADMIN") throw new ApiError("ERR-AUTH-003", 403, "金额档复核人须为超级管理员");
  const rows = await prisma.routeConfig.findMany({ where: { line: "AMOUNT", status: "PENDING_REVIEW" } });
  if (!rows.length) throw new ApiError("ERR-ROUTE-001", 400, "没有待复核的金额档");
  if (rows.some((row) => row.draftedBy === actor.id || row.submittedBy === actor.id)) {
    throw new ApiError("ERR-RULE-001", 403, "起草人与复核人不能为同一账号");
  }
  if (decision === "REJECT") {
    await prisma.routeConfig.updateMany({ where: { line: "AMOUNT", status: "PENDING_REVIEW" }, data: { status: "DRAFT", reviewedBy: actor.id } });
    return { status: "DRAFT" };
  }
  await prisma.routeConfig.updateMany({ where: { line: "AMOUNT", status: "PUBLISHED" }, data: { status: "ARCHIVED" } });
  await prisma.routeConfig.updateMany({ where: { line: "AMOUNT", status: "PENDING_REVIEW" }, data: { status: "PUBLISHED", reviewedBy: actor.id } });
  await audit(actor.id, "rule.publish", "route", "AMOUNT", "金额档发布");
  return { status: "PUBLISHED" };
}

export function applyAmountBands(plan: RoutePlan, bands: { minAmount: number | null; maxAmount: number | null; label: string | null; nodesJson: string; days: number | null }[]) {
  const usable = bands.filter((band) => band.minAmount != null);
  const hit = usable.find((band) => plan.amount >= (band.minAmount || 0) && (band.maxAmount == null || plan.amount < band.maxAmount));
  if (!hit) return null;
  let nodes: string[] = [];
  try {
    nodes = JSON.parse(hit.nodesJson) as string[];
  } catch {
    nodes = [];
  }
  return {
    ...plan,
    nodes: nodes.length ? nodes : plan.nodes,
    decisionLayer: hit.label || plan.decisionLayer,
    markers: [...plan.markers, `金额档 ${hit.label || ""} · ${hit.days || 0} 天`],
  };
}

export async function publishedAmountBands() {
  return prisma.routeConfig.findMany({ where: { line: "AMOUNT", status: "PUBLISHED" } });
}
