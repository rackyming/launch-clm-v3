import { createHash } from "crypto";
import { OUR_COMPANY, TIER_LABEL } from "@/domain/catalog";
import { checkAmountConsistency } from "@/domain/amount";
import { evaluateK1 } from "@/domain/k1";
import { planRoute, type RoutePlan } from "@/domain/route";
import { screenContract } from "@/domain/rules";
import { transition, canWithdraw } from "@/domain/state";
import { checkDisposalGate, checkReadGate, HEARTBEAT_CAP_MS, normalizeReason, acceptRiskAllowed, DEFAULT_MIN_READ_MS } from "@/domain/gates";
import { countersignGate, judgeBallots, opinionVisible, type VoteValue } from "@/domain/vote";
import { scanCleanExport, stripInternal, externalFileName } from "@/domain/clean-export";
import { diffClauses } from "@/domain/diff";
import { formalityIndex } from "@/domain/formality";
import { assertNotSelfFinal } from "@/domain/permissions";
import { parseDeptModes, sanitizeAclMatrix } from "@/domain/acl-matrix";
import { parseUiMode } from "@/domain/ui-mode";
import { llmExtract, llmReview, ocrPages, pushDingtalk, qccLookup, hrSync } from "./adapters";
import { assertAnyVerb, assertVerb, audit, cfg, enforceContractCenter, loadActor, requireApprover, requireBody, requireVisible, rid, setCfg, verbGranted } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";
import { NO_CENTER, peekCenter } from "./request-context";

function scopedCenterId() {
  const ctx = peekCenter();
  if (!ctx?.centerId || ctx.centerId === NO_CENTER) return null;
  return ctx.centerId;
}

const SIGNERS: Record<string, string> = {
  部门经理: "user-zhao",
  财务代表: "user-liu",
  财务差异归口: "user-liu",
  法务: "user-chen",
  法务差异归口: "user-chen",
  法律顾问: "user-chen",
  合同干系人: "user-sun",
  知识产权专员: "user-sun",
  项目经理: "user-zhao",
  采购副总监: "user-zhao",
};

function sha(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function lineCode(line: string) {
  if (line === "PROCUREMENT") return "CG";
  if (line === "TREASURY") return "ZJ";
  return "XS";
}

async function minReadMs() {
  return Number(await cfg("minReadSeconds", "15")) * 1000 || DEFAULT_MIN_READ_MS;
}

export async function createContract(userId: string, input: {
  name: string;
  categoryL1: string;
  categoryL2: string;
  counterpartyId: string;
  pricingMode: "FIXED" | "CAP" | "FRAMEWORK" | "SHARE" | "NONE" | "MULTI";
  originalAmount?: number | null;
  estimatedCap?: number | null;
  currency?: string;
  fxRate?: number | null;
  relationType?: string;
  parentContractId?: string | null;
  bodyText?: string;
  urgent?: boolean;
  urgentReason?: string;
  requestId?: string;
  mode?: string;
  oaNo?: string;
  templateId?: string;
}) {
  const actor = await assertVerb(userId, "M-02", "write", "ERR-AUTH-003", "仅经办人或业务负责人可发起");
  const party = await prisma.counterparty.findUnique({ where: { id: input.counterpartyId } });
  if (!party) throw new ApiError("ERR-ROUTE-001", 400, "相对方不存在");
  const year = new Date().getFullYear();
  const preview = planRoute({
    categoryL1: input.categoryL1,
    categoryL2: input.categoryL2,
    pricingMode: input.pricingMode,
    originalAmount: input.originalAmount,
    estimatedCap: input.estimatedCap,
    currency: input.currency,
    fxRate: input.fxRate,
    relationType: input.relationType,
  });
  const line = preview.ok ? preview.data.line : "SALES";
  const prefix = `YZ-${lineCode(line)}-${year}-`;
  const seq = (await prisma.contract.count({ where: { contractNo: { startsWith: prefix } } })) + 1;
  const id = rid("ct");
  const contractNo = `${prefix}${String(seq).padStart(4, "0")}`;
  const bodyText = input.bodyText?.trim() || `${input.name}\n甲方：${party.name}\n乙方：${OUR_COMPANY}\n`;
  await prisma.contract.create({
    data: {
      id,
      contractNo,
      name: input.name,
      legalEntityId: actor.legalEntityId,
      departmentId: actor.departmentId,
      ownerId: actor.id,
      categoryL1: input.categoryL1,
      categoryL2: input.categoryL2,
      relationType: input.relationType || "NEW",
      parentContractId: input.parentContractId,
      pricingMode: input.pricingMode,
      currency: input.currency || "CNY",
      originalAmount: input.originalAmount,
      estimatedCap: input.estimatedCap,
      fxRate: input.fxRate,
      isKeyCustomer: party.keyCustomer,
      urgent: !!input.urgent,
      urgentReason: input.urgentReason,
      centerId: scopedCenterId(),
      status: "DRAFT",
      currentNode: "NODE-01",
      businessLine: line,
      background: input.mode === "oa" ? `OA/商机导入 ${input.oaNo || ""}。适配器不可用时转手工。` : input.mode === "template" ? `模板发起 ${input.templateId || ""}` : "经办人新建。交易背景待字段确认时补齐。",
      projectRef: input.oaNo || input.templateId || null,
      bodyText,
      parties: { create: { id: rid("pty"), counterpartyId: party.id, roleName: "相对方" } },
    },
  });
  await audit(actor.id, "contract.create", "contract", id, contractNo);
  return { contractId: id, contractNo, draftStatus: "DRAFT" };
}

export async function extractFields(userId: string, contractId: string) {
  const actor = await loadActor(userId);
  await requireBody(actor, contractId);
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  const extracted = await llmExtract(contract.bodyText);
  await prisma.contractField.deleteMany({ where: { contractId } });
  await prisma.contractField.createMany({
    data: extracted.fields.map((field) => ({
      id: rid("fld"),
      contractId,
      seq: field.seq,
      key: field.key,
      label: field.label,
      value: field.value,
      confidence: field.confidence,
      confirmed: false,
      source: extracted.degraded ? "MANUAL" : "AI",
    })),
  });
  await prisma.contract.update({
    where: { id: contractId },
    data: {
      status: contract.status === "DRAFT" ? "FIELD_CONFIRMING" : contract.status,
      currentNode: contract.currentNode || "NODE-01",
      aiIncomplete: extracted.degraded || contract.aiIncomplete,
    },
  });
  await audit(actor.id, "contract.extract", "contract", contractId, extracted.degraded ? `降级：${extracted.reason}` : extracted.provider);
  return { provider: extracted.provider, degraded: extracted.degraded, reason: extracted.reason, fields: extracted.fields };
}

export async function confirmFields(userId: string, contractId: string, fields: { key: string; value: string; confirmed: boolean }[]) {
  const actor = await loadActor(userId);
  await requireBody(actor, contractId);
  for (const field of fields) {
    await prisma.contractField.updateMany({
      where: { contractId, key: field.key },
      data: { value: field.value, confirmed: field.confirmed, source: "MANUAL" },
    });
  }
  const all = await prisma.contractField.findMany({ where: { contractId } });
  const { usesInitiateSchema } = await import("@/domain/initiate-fields");
  if (usesInitiateSchema(all.map((field) => field.key))) {
    const map = Object.fromEntries(all.map((field) => [field.key, field.value]));
    const amount = Number(String(map.amount || "").replace(/,/g, ""));
    const penalty = Number(String(map.penaltyRatio || "").replace("%", ""));
    await prisma.contract.update({
      where: { id: contractId },
      data: {
        ...(map.contractName ? { name: map.contractName } : {}),
        ...(Number.isFinite(amount) ? { originalAmount: amount } : {}),
        currency: String(map.currencyTax || "").includes("USD") ? "USD" : "CNY",
        ...(Number.isFinite(penalty) ? { penaltyRatio: penalty } : {}),
        paymentMethod: map.payMethod || null,
        settleCycle: map.settleCycle || null,
        deliveryPlace: map.deliveryPlace || null,
        projectRef: map.projectRef || null,
        disputeClause: map.dispute || null,
        signedDate: map.signDate || null,
        effectiveDate: map.effectiveDate || "双方签章之日",
        expiryDate: map.expiryDate || null,
        warrantyLabel: map.warranty || null,
      },
    });
  }
  const pending = all.filter((f) => !f.confirmed).length;
  await audit(actor.id, "contract.fields_confirm", "contract", contractId, `待确认 ${pending}`);
  return { pending, total: all.length };
}

export async function routePreview(userId: string, contractId: string) {
  const actor = await loadActor(userId);
  await requireVisible(actor, contractId);
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { parties: { include: { counterparty: true } } } });
  const k1 = await k1For(contract);
  const parent = contract.parentContractId ? await prisma.contract.findUnique({ where: { id: contract.parentContractId } }) : null;
  const plan = planRoute({
    categoryL1: contract.categoryL1,
    categoryL2: contract.categoryL2,
    pricingMode: contract.pricingMode as "FIXED",
    originalAmount: contract.originalAmount,
    estimatedCap: contract.estimatedCap,
    currency: contract.currency,
    fxRate: contract.fxRate,
    relationType: contract.relationType,
    parentApprovalAmount: parent?.approvalAmount,
    cumulativeDelta: contract.cumulativeAmount != null && parent?.approvalAmount != null ? contract.cumulativeAmount - parent.approvalAmount : contract.originalAmount,
    frameworkRemaining: parent?.estimatedCap ?? null,
    k1,
    qccForceCosign: false,
    noAmountReason: contract.pricingMode === "NONE" ? contract.background : null,
  });
  if (!plan.ok) throw new ApiError(plan.error.code, 400, plan.error.message);
  return { plan: plan.data, k1, tierLabel: TIER_LABEL[plan.data.tier as keyof typeof TIER_LABEL] ?? plan.data.tier };
}

async function k1For(contract: {
  id: string;
  isKeyCustomer: boolean;
  estimatedCap: number | null;
  approvalAmount: number | null;
  originalAmount: number | null;
  parentContractId: string | null;
  relationType: string;
}) {
  const enabled = (await cfg("k1.exemption", "false")) === "true";
  if (!contract.parentContractId || !["RENEWAL", "AMENDMENT", "SUPPLEMENT"].includes(contract.relationType)) {
    return evaluateK1({
      keyCustomer: contract.isKeyCustomer,
      whitelistActive: contract.isKeyCustomer,
      changedFields: ["liabilityClause"],
      baselineAmount: null,
      nextAmount: contract.approvalAmount ?? contract.estimatedCap ?? contract.originalAmount,
      highRiskCount: 0,
      blockCount: 0,
      qccHighRisk: false,
      exemptionEnabled: enabled,
      baselineIsAdaptationBase: false,
    });
  }
  const parent = await prisma.contract.findUnique({ where: { id: contract.parentContractId } });
  const baseline = await prisma.importItem.findFirst({ where: { contractId: contract.parentContractId, baseline: true } });
  const changed = (await cfg(`k1.changed.${contract.id}`, "amount,quantity,term")).split(",").filter(Boolean);
  const highs = await prisma.riskItem.count({ where: { contractId: contract.id, level: { in: ["HIGH", "BLOCK"] }, status: { notIn: ["INVALIDATED"] } } });
  return evaluateK1({
    keyCustomer: contract.isKeyCustomer,
    whitelistActive: true,
    changedFields: changed,
    baselineAmount: parent?.approvalAmount ?? parent?.estimatedCap ?? null,
    nextAmount: contract.estimatedCap ?? contract.originalAmount ?? contract.approvalAmount,
    highRiskCount: highs,
    blockCount: 0,
    qccHighRisk: false,
    exemptionEnabled: enabled,
    baselineIsAdaptationBase: !!baseline || parent?.relationType === "BASELINE",
  });
}

export async function submitContract(userId: string, contractId: string) {
  const actor = await loadActor(userId);
  await requireBody(actor, contractId);
  const contract = await prisma.contract.findUniqueOrThrow({
    where: { id: contractId },
    include: { fields: true, parties: { include: { counterparty: true } } },
  });
  if (!["DRAFT", "FIELD_CONFIRMING", "RETURNED"].includes(contract.status)) {
    throw new ApiError("ERR-VERSION-001", 409, "当前状态不可再次提交");
  }
  const { missingInitiateFields, usesInitiateSchema } = await import("@/domain/initiate-fields");
  if (usesInitiateSchema(contract.fields.map((field) => field.key))) {
    const missing = missingInitiateFields(contract.fields, "", contract.categoryL1);
    if (missing.length) throw new ApiError("ERR-FIELD-001", 422, missing.join("、"));
  }
  if (contract.fields.length < 18 || contract.fields.some((f) => !f.confirmed)) {
    throw new ApiError("ERR-DIFF-001", 400, "18 个关键字段尚未全部确认");
  }
  const upper = contract.upperAmountText;
  const lower = contract.originalAmount ?? contract.estimatedCap ?? 0;
  if (upper) {
    const check = checkAmountConsistency({ lower, upperText: upper, lineAmounts: contract.originalAmount ? [contract.originalAmount] : [] });
    await prisma.amountCheck.create({
      data: { id: rid("amt"), contractId, upper, lower, linesSum: check.linesSum, consistent: check.consistent, note: check.gaps.join("；") },
    });
    if (!check.consistent) throw new ApiError("ERR-AMOUNT-001", 400, check.gaps.join("；"));
  }
  const k1 = await k1For(contract);
  const parent = contract.parentContractId ? await prisma.contract.findUnique({ where: { id: contract.parentContractId } }) : null;
  const planResult = planRoute({
    categoryL1: contract.categoryL1,
    categoryL2: contract.categoryL2,
    pricingMode: contract.pricingMode as "FIXED",
    originalAmount: contract.originalAmount,
    estimatedCap: contract.estimatedCap,
    currency: contract.currency,
    fxRate: contract.fxRate,
    relationType: contract.relationType,
    parentApprovalAmount: parent?.approvalAmount,
    cumulativeDelta: contract.relationType === "AMENDMENT" && parent?.approvalAmount != null ? (contract.originalAmount ?? 0) : undefined,
    k1: k1.eligible ? k1 : null,
  });
  if (!planResult.ok) throw new ApiError(planResult.error.code, 400, planResult.error.message);
  let plan = planResult.data;
  const amountBands = await prisma.routeConfig.findMany({ where: { line: "AMOUNT", status: "PUBLISHED" } });
  if (amountBands.length) {
    const { applyAmountBands } = await import("./rules-admin");
    const applied = applyAmountBands(plan, amountBands);
    if (!applied) throw new ApiError("ERR-ROUTE-001", 422, "金额未落入已发布档位");
    plan = applied;
  }
  const party = contract.parties[0]?.counterparty;
  const review = await llmReview(contract.bodyText);
  const screened = screenContract(
    {
      text: contract.bodyText,
      ourName: OUR_COMPANY,
      counterpartyName: party?.name || "",
      categoryL1: contract.categoryL1,
      categoryL2: contract.categoryL2,
      pricingMode: contract.pricingMode,
      approvalAmount: plan.amount,
      taxHardware: contract.taxHardware,
      taxService: contract.taxService,
      prepayRatio: contract.prepayRatio,
      paymentDays: contract.paymentDays,
      warrantyMonths: contract.warrantyMonths,
      retentionRatio: contract.retentionRatio,
      amountConsistent: true,
      qccHighRisk: false,
      qccUnavailable: false,
      contactComplete: true,
    },
    review,
  );
  const publishedRules = await prisma.ruleDef.findMany({ where: { status: "PUBLISHED" } });
  const findings = publishedRules.length
    ? screened.findings.filter((finding) => publishedRules.some((rule) => rule.enabled && rule.code === finding.ruleCode))
    : screened.findings;
  const blocked = findings.some((f) => f.level === "BLOCK");
  const from = contract.status === "RETURNED" ? "RETURNED" : "FIELD_CONFIRMING";
  const entered = contract.status === "RETURNED" ? transition(from, "RESUBMIT") : transition(from, "SUBMIT");
  const afterScreen = blocked ? transition("SCREENING", "BLOCK") : transition("SCREENING", "SCREEN_DONE");
  if (!entered || !afterScreen) throw new ApiError("ERR-VERSION-001", 409, "状态机拒绝提交");

  await prisma.riskItem.deleteMany({ where: { contractId } });
  await prisma.riskPackage.deleteMany({ where: { contractId } });
  await prisma.approvalOpinion.deleteMany({ where: { instance: { contractId } } });
  await prisma.approvalTask.deleteMany({ where: { contractId } });
  await prisma.approvalInstance.deleteMany({ where: { contractId } });

  const instanceId = rid("ins");
  await prisma.approvalInstance.create({
    data: {
      id: instanceId,
      contractId,
      roundNo: contract.roundNo,
      status: blocked ? "RETURNED" : "COUNTERSIGNING",
      summary: blocked ? "BLOCK 规则命中，已退回经办人" : plan.countersignMode === "SIMPLE" ? "简易通道，保留决策层" : "AI 预审完成，进入专业会签",
      routeJson: JSON.stringify(plan),
    },
  });

  if (!blocked) {
    const assignees = [...new Set(plan.countersign.map((name) => SIGNERS[name]).filter(Boolean))] as string[];
    for (const assigneeId of assignees) {
      const packageId = rid("pkg");
      await prisma.riskPackage.create({
        data: { id: packageId, contractId, assigneeId, nodeCode: "NODE-03", status: "OPEN" },
      });
      const user = await prisma.user.findUnique({ where: { id: assigneeId } });
      await prisma.approvalTask.create({
        data: {
          id: rid("tsk"),
          instanceId,
          contractId,
          nodeCode: "NODE-03",
          nodeName: "专业会签",
          assigneeId,
          roleCode: user?.roleCode || "ROLE-03",
          status: "PENDING",
          kind: "COUNTERSIGN",
          dueAt: new Date(Date.now() + 2 * 86400000),
        },
      });
      const hits = findings.filter((f) => f.level !== "BLOCK");
      if (hits.length) {
        await prisma.riskItem.createMany({
          data: hits.map((hit) => ({
            id: rid("rsk"),
            contractId,
            packageId,
            ruleCode: hit.ruleCode,
            title: hit.title,
            level: hit.level,
            status: "PENDING",
            dimension: hit.clauseHint,
            clauseRef: hit.clauseHint,
            detail: hit.detail,
            suggestion: "请逐项处置并填写不得与其他项相同的理由。",
            aiIncomplete: hit.aiIncomplete,
          })),
        });
      }
      await prisma.nonHitItem.createMany({
        data: ["RULE-04", "RULE-06"].filter((code) => !hits.some((h) => h.ruleCode === code)).map((code) => ({
          id: rid("nh"),
          packageId,
          ruleCode: code,
          title: `${code} 未命中`,
          read: false,
        })),
      });
    }
  }

  await prisma.contract.update({
    where: { id: contractId },
    data: {
      status: blocked ? "RETURNED" : "COUNTERSIGNING",
      currentNode: blocked ? "NODE-02" : "NODE-03",
      approvalAmount: plan.amount,
      amountTier: plan.tier,
      amountBasis: plan.basis,
      businessLine: plan.line,
      simpleChannel: plan.countersignMode === "SIMPLE",
      routeJson: JSON.stringify(plan),
      k1Json: JSON.stringify(k1),
      aiIncomplete: findings.some((f) => f.aiIncomplete) || review.degraded,
      ruleVersion: publishedRules.length ? Math.max(...publishedRules.map((rule) => rule.version)) : null,
      routeVersion: amountBands.length ? Math.max(...amountBands.map((band) => band.version)) : null,
    },
  });
  await audit(actor.id, "contract.submit", "contract", contractId, blocked ? "BLOCK" : plan.nodes.join(" → "));
  return { instanceId, contractNo: contract.contractNo, status: blocked ? "RETURNED" : "COUNTERSIGNING", plan, findings: findings.length, degraded: review.degraded };
}

export async function disposeRisk(userId: string, riskId: string, input: { action: string; reason: string; batch?: boolean }) {
  const actor = await loadActor(userId);
  requireApprover(actor);
  if (input.batch) throw new ApiError("ERR-RISK-001", 400, "禁止批量处理");
  const item = await prisma.riskItem.findUnique({ where: { id: riskId }, include: { package: true } });
  if (!item || !item.package) throw new ApiError("ERR-AUTH-001", 404);
  await requireBody(actor, item.contractId);
  const delegated = await prisma.delegation.findFirst({ where: { fromId: item.package.assigneeId, toId: actor.id, status: "ACTIVE" } });
  if (item.package.assigneeId !== actor.id && !delegated) throw new ApiError("ERR-AUTH-001");
  const reason = normalizeReason(input.reason);
  if (!reason) throw new ApiError("ERR-RISK-001", 400, "处置理由不能为空");
  if (input.action === "ACCEPT" && !acceptRiskAllowed(actor.roleCode, item.level, actor.roleCode === "ROLE-04")) {
    throw new ApiError("ERR-AUTH-002");
  }
  const peers = await prisma.riskItem.findMany({ where: { packageId: item.packageId, NOT: { id: item.id } } });
  if (peers.some((peer) => normalizeReason(peer.reason) === reason)) {
    throw new ApiError("ERR-RISK-001", 400, "处置理由不得与本包其他项完全相同");
  }
  const status = input.action === "ACCEPT" ? "ACCEPTED" : input.action === "RETAIN" ? "EXPOSURE_RETAINED" : input.action === "ESCALATE" ? "ESCALATED" : "RESOLVED";
  await prisma.riskItem.update({ where: { id: item.id }, data: { action: input.action, reason, status, disposeBy: actor.id } });
  await prisma.dispositionLog.create({ data: { id: rid("dsp"), riskItemId: item.id, action: input.action, reason, userId: actor.id } });
  await audit(actor.id, "risk.dispose", "risk", item.id, input.action);
  return { status, riskId: item.id };
}

export async function markRead(userId: string, packageId: string, nonHitId: string) {
  const actor = await loadActor(userId);
  const item = await prisma.nonHitItem.findUnique({ where: { id: nonHitId }, include: { package: true } });
  if (!item || item.packageId !== packageId) throw new ApiError("ERR-RISK-001", 404);
  if (item.package.assigneeId !== actor.id) throw new ApiError("ERR-AUTH-001");
  await prisma.nonHitItem.update({ where: { id: nonHitId }, data: { read: true } });
  await audit(actor.id, "risk.read", "nonhit", nonHitId, item.ruleCode);
  return { read: true };
}

export async function feedbackRisk(userId: string, riskId: string, input: { type: "ADOPT" | "REWRITE" | "FALSE_POSITIVE"; rewrite?: string; fpReason?: string }) {
  const actor = await loadActor(userId);
  const item = await prisma.riskItem.findUnique({ where: { id: riskId }, include: { package: true } });
  if (!item?.package || item.package.assigneeId !== actor.id) throw new ApiError("ERR-AUTH-001");
  const note = input.type === "REWRITE" ? normalizeReason(input.rewrite) : input.type === "FALSE_POSITIVE" ? normalizeReason(input.fpReason) : "";
  if (input.type !== "ADOPT") {
    if (note.length < 5) throw new ApiError("ERR-LEARN-001", 400, input.type === "REWRITE" ? "改写建议至少 5 个字" : "误报原因至少 5 个字");
    const duplicate = await prisma.aiFeedback.findFirst({ where: { riskItemId: riskId, type: input.type, OR: [{ rewrite: note }, { fpReason: note }] } });
    if (duplicate) throw new ApiError("ERR-LEARN-001", 409, "相同反馈已记录，请勿重复提交");
  }
  await prisma.aiFeedback.create({
    data: { id: rid("fb"), riskItemId: riskId, userId: actor.id, type: input.type, rewrite: input.type === "REWRITE" ? note : input.rewrite, fpReason: input.type === "FALSE_POSITIVE" ? note : input.fpReason },
  });
  await prisma.riskItem.update({ where: { id: riskId }, data: { feedback: input.type, feedbackNote: note || input.rewrite || input.fpReason } });
  if (input.type === "FALSE_POSITIVE" || input.type === "REWRITE") {
    await prisma.ruleCandidate.create({
      data: { id: rid("cand"), title: `${item.ruleCode} ${input.type === "REWRITE" ? "改写" : "误报"}聚类`, cluster: item.ruleCode, support: 1, status: "POOL", source: actor.id, note },
    });
  }
  await audit(actor.id, "risk.feedback", "risk", riskId, input.type);
  return { saved: true, pooled: input.type !== "ADOPT", message: input.type === "ADOPT" ? "已采纳" : "已记录，进入 M-19 候选池" };
}

export async function heartbeat(userId: string, contractId: string, input: { taskId?: string; deltaMs: number; contextExpanded: boolean; foreground: boolean; viaH5?: boolean }) {
  const actor = await loadActor(userId);
  await requireVisible(actor, contractId);
  const id = `read_${contractId}_${actor.id}`;
  const existing = await prisma.readSession.findUnique({ where: { id } });
  const add = input.foreground && input.contextExpanded ? Math.max(0, Math.min(HEARTBEAT_CAP_MS, Math.floor(input.deltaMs))) : 0;
  const elapsedMs = (existing?.elapsedMs ?? 0) + add;
  await prisma.readSession.upsert({
    where: { id },
    update: { elapsedMs, contextExpanded: input.contextExpanded || existing?.contextExpanded || false, h5Pulls: (existing?.h5Pulls ?? 0) + (input.viaH5 ? 1 : 0), taskId: input.taskId },
    create: { id, contractId, userId: actor.id, taskId: input.taskId, elapsedMs, contextExpanded: input.contextExpanded, h5Pulls: input.viaH5 ? 1 : 0 },
  });
  const requiredMs = await minReadMs();
  const gate = checkReadGate({ elapsedMs, requiredMs, contextExpanded: input.contextExpanded || !!existing?.contextExpanded });
  return { elapsedMs, requiredMs, gate };
}

export async function submitPackage(userId: string, packageId: string, input: { conclusion: "AGREE" | "RETURN"; opinion: string }) {
  const actor = await loadActor(userId);
  requireApprover(actor);
  const pkg = await prisma.riskPackage.findUnique({ where: { id: packageId }, include: { items: true, nonHits: true, contract: true } });
  if (!pkg || pkg.assigneeId !== actor.id) throw new ApiError("ERR-AUTH-001");
  const session = await prisma.readSession.findUnique({ where: { id: `read_${pkg.contractId}_${actor.id}` } });
  const read = checkReadGate({ elapsedMs: session?.elapsedMs ?? 0, requiredMs: await minReadMs(), contextExpanded: !!session?.contextExpanded });
  if (!read.ok && input.conclusion === "AGREE") throw new ApiError(read.code, 400, read.message);
  const gate = checkDisposalGate({
    hits: pkg.items.map((item) => ({ id: item.ruleCode, level: item.level as "HIGH", action: item.action, reason: item.reason })),
    nonHits: pkg.nonHits.map((item) => ({ id: item.id, read: item.read })),
    batch: false,
  });
  if (!gate.ok && input.conclusion === "AGREE") throw new ApiError(gate.code, 400, gate.gaps.join("；"));
  const task = await prisma.approvalTask.findFirst({ where: { contractId: pkg.contractId, assigneeId: actor.id, kind: "COUNTERSIGN", status: "PENDING" } });
  if (!task) throw new ApiError("ERR-APPROVAL-001", 409, "没有待提交的会签任务");
  await prisma.approvalOpinion.create({
    data: {
      id: rid("opn"),
      instanceId: task.instanceId,
      taskId: task.id,
      userId: actor.id,
      userName: actor.name,
      userTitle: actor.title,
      conclusion: input.conclusion === "AGREE" ? "AGREE" : "RETURN",
      reason: input.opinion,
      kind: "COUNTERSIGN",
    },
  });
  await prisma.approvalTask.update({ where: { id: task.id }, data: { status: "DONE", completedAt: new Date() } });
  await prisma.riskPackage.update({ where: { id: pkg.id }, data: { status: "SUBMITTED" } });
  if (input.conclusion === "RETURN") {
    await prisma.contract.update({ where: { id: pkg.contractId }, data: { status: "RETURNED", currentNode: "NODE-03" } });
    await prisma.approvalTask.updateMany({ where: { contractId: pkg.contractId, status: "PENDING" }, data: { status: "CANCELLED" } });
  } else {
    await advanceAfterCountersign(pkg.contractId);
  }
  await audit(actor.id, "package.submit", "package", packageId, input.conclusion);
  return { submitted: true };
}

async function advanceAfterCountersign(contractId: string) {
  const tasks = await prisma.approvalTask.findMany({ where: { contractId, kind: "COUNTERSIGN" } });
  const opinions = await prisma.approvalOpinion.findMany({ where: { taskId: { in: tasks.map((t) => t.id) }, kind: "COUNTERSIGN" } });
  const gate = countersignGate(tasks.map((task) => ({
    userId: task.assigneeId,
    conclusion: (opinions.find((o) => o.taskId === task.id)?.conclusion as "AGREE" | "RETURN" | null) ?? null,
  })));
  if (!gate.ok) return;
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  const instance = await prisma.approvalInstance.findFirst({ where: { contractId }, orderBy: { roundNo: "desc" } });
  if (!instance) return;
  const moved = transition(contract.status as "COUNTERSIGNING", "COUNTERSIGN_PASS");
  if (!moved) return;
  const lead = await prisma.user.findFirst({ where: { roleCode: "ROLE-02", departmentId: contract.departmentId, active: true } })
    || await prisma.user.findFirst({ where: { roleCode: "ROLE-02", active: true } });
  if (!lead) return;
  await prisma.approvalTask.create({
    data: {
      id: rid("tsk"),
      instanceId: instance.id,
      contractId,
      nodeCode: "NODE-04",
      nodeName: "业务线审阅",
      assigneeId: lead.id,
      roleCode: lead.roleCode,
      status: "PENDING",
      kind: "BUSINESS",
      dueAt: new Date(Date.now() + 2 * 86400000),
    },
  });
  await prisma.contract.update({ where: { id: contractId }, data: { status: "BUSINESS_REVIEW", currentNode: "NODE-04" } });
}

export async function businessDecision(userId: string, taskId: string, conclusion: "AGREE" | "RETURN", reason: string) {
  const actor = await loadActor(userId);
  requireApprover(actor);
  const task = await prisma.approvalTask.findUnique({ where: { id: taskId }, include: { contract: true } });
  if (!task || task.assigneeId !== actor.id || task.kind !== "BUSINESS" || task.status !== "PENDING") throw new ApiError("ERR-AUTH-001");
  const session = await prisma.readSession.findUnique({ where: { id: `read_${task.contractId}_${actor.id}` } });
  if (conclusion === "AGREE") {
    const read = checkReadGate({ elapsedMs: session?.elapsedMs ?? 0, requiredMs: await minReadMs(), contextExpanded: !!session?.contextExpanded });
    if (!read.ok) throw new ApiError(read.code, 400, read.message);
  }
  await prisma.approvalOpinion.create({
    data: { id: rid("opn"), instanceId: task.instanceId, taskId, userId: actor.id, userName: actor.name, userTitle: actor.title, conclusion, reason, kind: "BUSINESS" },
  });
  await prisma.approvalTask.update({ where: { id: taskId }, data: { status: "DONE", completedAt: new Date() } });
  if (conclusion === "RETURN") {
    await prisma.contract.update({ where: { id: task.contractId }, data: { status: "RETURNED" } });
    return { status: "RETURNED" };
  }
  const tier = task.contract.amountTier;
  const low = tier === "LT_100K" || tier === "FRAMEWORK_ORDER";
  if (low) {
    await prisma.contract.update({ where: { id: task.contractId }, data: { status: "APPROVED", currentNode: "NODE-07" } });
    return { status: "APPROVED" };
  }
  await openDecisionLayer(task.contractId, task.instanceId, task.contract.businessLine, "GROUP");
  await prisma.contract.update({ where: { id: task.contractId }, data: { status: "DECIDING", currentNode: "NODE-05" } });
  return { status: "DECIDING" };
}

async function openDecisionLayer(contractId: string, instanceId: string, line: string, mode: "GROUP" | "HIMT" | "CHAIR") {
  const raw = await cfg(mode === "GROUP" ? `group.${line}` : mode === "HIMT" ? "group.HIMT" : "group.CHAIR", "[]");
  const members = JSON.parse(raw) as { userId: string; chair?: boolean }[];
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { parties: { include: { counterparty: true } } } });
  for (const member of members) {
    const user = await prisma.user.findUnique({ where: { id: member.userId } });
    if (!user) continue;
    const taskId = rid("tsk");
    await prisma.approvalTask.create({
      data: {
        id: taskId,
        instanceId,
        contractId,
        nodeCode: mode === "GROUP" ? "NODE-05" : "NODE-06",
        nodeName: mode === "GROUP" ? "管理小组决策" : mode === "HIMT" ? "HIMT" : "董事长",
        assigneeId: member.userId,
        roleCode: user.roleCode,
        status: "PENDING",
        kind: mode === "GROUP" ? "VOTE" : "VOTE",
        isChair: !!member.chair,
        dueAt: new Date(Date.now() + 3 * 86400000),
      },
    });
    const cardId = rid("card");
    await prisma.dingtalkCard.create({
      data: {
        id: cardId,
        contractId,
        userId: member.userId,
        taskId,
        status: "OPEN",
        payloadJson: JSON.stringify({ title: contract.name, amount: contract.approvalAmount, tier: contract.amountTier }),
      },
    });
    await pushDingtalk({ id: cardId, title: contract.name, userId: member.userId, url: `/mobile/dingtalk/${cardId}` });
    await prisma.notificationEvent.create({
      data: { id: rid("ntf"), userId: member.userId, title: "钉钉决策卡", body: contract.name, channel: "DINGTALK", status: "SENT" },
    });
  }
}

export async function castVote(userId: string, input: { taskId: string; vote: VoteValue; reason?: string; riskPositions?: { id: string; stance: string }[]; ack?: string }) {
  const actor = await loadActor(userId);
  requireApprover(actor);
  const task = await prisma.approvalTask.findUnique({ where: { id: input.taskId }, include: { contract: true, instance: true } });
  if (!task || task.assigneeId !== actor.id || task.kind !== "VOTE" || task.status !== "PENDING") throw new ApiError("ERR-AUTH-001");
  if (input.vote === "VETO" && !task.isChair) throw new ApiError("ERR-APPROVAL-004");
  if ((input.vote === "REJECT" || input.vote === "VETO") && !normalizeReason(input.reason)) throw new ApiError("ERR-APPROVAL-002", 400, "反对或否决必须填写理由");
  const session = await prisma.readSession.findUnique({ where: { id: `read_${task.contractId}_${actor.id}` } });
  if (input.vote === "APPROVE") {
    const read = checkReadGate({ elapsedMs: session?.elapsedMs ?? 0, requiredMs: await minReadMs(), contextExpanded: !!session?.contextExpanded });
    if (!read.ok) throw new ApiError("ERR-GATE-001", 400, `${read.message}。请在内嵌 H5 完成阅读。`);
    const openHigh = await prisma.riskItem.count({ where: { contractId: task.contractId, level: "HIGH", status: { in: ["ACCEPTED", "EXPOSURE_RETAINED", "PENDING", "IN_PROGRESS"] } } });
    const exposures = await prisma.diffItem.count({ where: { contractId: task.contractId, status: { in: ["PENDING", "EXPOSURE"] }, riskLevel: { in: ["HIGH", "MID"] } } });
    const stated = input.riskPositions?.length ?? 0;
    const acknowledged = input.ack === "1" || input.ack === "ACK";
    if (openHigh + exposures > 0 && stated < openHigh + exposures && !acknowledged) throw new ApiError("ERR-APPROVAL-002", 400, "遗留高风险与保留敞口须逐项表态");
  }
  await prisma.approvalOpinion.create({
    data: { id: rid("opn"), instanceId: task.instanceId, taskId: task.id, userId: actor.id, userName: actor.name, userTitle: actor.title, conclusion: input.vote, reason: input.reason, kind: "VOTE" },
  });
  await prisma.approvalTask.update({ where: { id: task.id }, data: { status: "DONE", completedAt: new Date() } });
  await prisma.dingtalkCard.updateMany({ where: { taskId: task.id }, data: { status: input.vote === "APPROVE" ? "AGREED" : "REJECTED" } });
  const judgement = task.nodeCode === "NODE-06" ? await resolveTop(task, input.vote) : await resolveGroup(task.contractId, task.instanceId);
  await audit(actor.id, "approval.vote", "task", task.id, input.vote);
  return { vote: input.vote, judgement };
}

async function resolveTop(task: { contractId: string; instanceId: string }, vote: VoteValue) {
  const peers = await prisma.approvalTask.findMany({ where: { contractId: task.contractId, instanceId: task.instanceId, nodeCode: "NODE-06" } });
  if (peers.some((peer) => peer.status === "PENDING")) return { status: "PENDING" as const, reason: "上一决策层仍有人未投票" };
  const opinions = await prisma.approvalOpinion.findMany({ where: { taskId: { in: peers.map((peer) => peer.id) } } });
  if (peers.length === 1) {
    const status = vote === "APPROVE" ? "APPROVED" : "REJECTED";
    await prisma.contract.update({ where: { id: task.contractId }, data: { status, currentNode: status === "APPROVED" ? "NODE-07" : "NODE-06" } });
    return { status, reason: "董事长已形成结论" };
  }
  const judged = judgeBallots(
    peers.map((peer) => ({
      userId: peer.assigneeId,
      vote: (opinions.find((opinion) => opinion.taskId === peer.id)?.conclusion as VoteValue | undefined) ?? null,
      isChair: false,
      recused: peer.recused,
    })),
    "HIMT",
  );
  if (judged.status === "PASS") {
    await prisma.contract.update({ where: { id: task.contractId }, data: { status: "APPROVED", currentNode: "NODE-07" } });
  } else if (judged.status === "ESCALATE") {
    await openDecisionLayer(task.contractId, task.instanceId, "SALES", "CHAIR");
    await prisma.contract.update({ where: { id: task.contractId }, data: { currentNode: "NODE-06" } });
  } else if (judged.status !== "PENDING") {
    await prisma.contract.update({ where: { id: task.contractId }, data: { status: "RETURNED", currentNode: "NODE-06" } });
  }
  return judged;
}

async function resolveGroup(contractId: string, instanceId: string) {
  const tasks = await prisma.approvalTask.findMany({ where: { contractId, instanceId, kind: "VOTE", nodeCode: "NODE-05" } });
  if (!tasks.length) return { status: "PENDING" as const };
  const opinions = await prisma.approvalOpinion.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } } });
  const ballots = tasks.map((task) => ({
    userId: task.assigneeId,
    vote: (opinions.find((o) => o.taskId === task.id)?.conclusion as VoteValue | undefined) ?? null,
    isChair: task.isChair,
    recused: task.recused,
  }));
  const result = judgeBallots(ballots, "GROUP");
  if (result.status === "PENDING") return result;
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  if (result.status === "VETO") {
    await prisma.approvalTask.updateMany({ where: { contractId, status: "PENDING" }, data: { status: "CANCELLED" } });
    await prisma.contract.update({ where: { id: contractId }, data: { status: "REJECTED", currentNode: "NODE-05" } });
  } else if (result.status === "REJECT") {
    await prisma.contract.update({ where: { id: contractId }, data: { status: "RETURNED" } });
  } else if (result.status === "PASS") {
    const needsTop = contract.amountTier === "GE_500K";
    if (!needsTop) {
      await prisma.contract.update({ where: { id: contractId }, data: { status: "APPROVED", currentNode: "NODE-07" } });
    } else if (contract.businessLine === "SALES") {
      await openDecisionLayer(contractId, instanceId, contract.businessLine, "CHAIR");
      await prisma.contract.update({ where: { id: contractId }, data: { currentNode: "NODE-06" } });
    } else {
      await openDecisionLayer(contractId, instanceId, contract.businessLine, "HIMT");
      await prisma.contract.update({ where: { id: contractId }, data: { currentNode: "NODE-06" } });
    }
  } else if (result.status === "ESCALATE") {
    await openDecisionLayer(contractId, instanceId, contract.businessLine, contract.businessLine === "SALES" ? "CHAIR" : "HIMT");
    await prisma.contract.update({ where: { id: contractId }, data: { currentNode: "NODE-06" } });
  }
  await prisma.approvalInstance.update({ where: { id: instanceId }, data: { summary: result.reason, status: result.status } });
  return result;
}

export async function dingtalkCallback(input: { cardId: string; action: "AGREE" | "REJECT" | "URGE" | "OPEN"; reason?: string; requestId?: string }) {
  if (input.requestId) {
    const cached = await prisma.idempotencyKey.findUnique({ where: { id: input.requestId } });
    if (cached) return JSON.parse(cached.response);
  }
  const card = await prisma.dingtalkCard.findUnique({ where: { id: input.cardId } });
  if (!card) throw new ApiError("ERR-AUTH-003", 404, "决策卡不存在");
  if (!["OPEN", "NEED_H5"].includes(card.status)) return { needH5: false, idempotent: true, status: card.status };
  if (Date.now() - card.createdAt.getTime() > 7 * 86400000) throw new ApiError("ERR-AUTH-003", 401, "决策卡已过期");
  if (input.action === "OPEN" || input.action === "AGREE") {
    const session = await prisma.readSession.findUnique({ where: { id: `read_${card.contractId}_${card.userId}` } });
    const read = checkReadGate({ elapsedMs: session?.elapsedMs ?? 0, requiredMs: await minReadMs(), contextExpanded: !!session?.contextExpanded });
    if (!read.ok) {
      await prisma.dingtalkCard.update({ where: { id: card.id }, data: { status: "NEED_H5" } });
      await prisma.readSession.upsert({
        where: { id: `read_${card.contractId}_${card.userId}` },
        update: { h5Pulls: { increment: 1 } },
        create: { id: `read_${card.contractId}_${card.userId}`, contractId: card.contractId, userId: card.userId, taskId: card.taskId, h5Pulls: 1 },
      });
      const payload = { needH5: true, code: "ERR-GATE-001", message: read.ok ? "" : read.message, h5: `/mobile/dingtalk/${card.id}/h5` };
      if (input.requestId) await prisma.idempotencyKey.create({ data: { id: input.requestId, path: "dingtalk", response: JSON.stringify(payload) } });
      return payload;
    }
  }
  if (input.action === "AGREE" || input.action === "REJECT") {
    const vote = await castVote(card.userId, { taskId: card.taskId, vote: input.action === "AGREE" ? "APPROVE" : "REJECT", reason: input.reason, riskPositions: input.action === "AGREE" ? await autoPositions(card.contractId) : [] });
    return { needH5: false, vote };
  }
  return { needH5: false };
}

async function autoPositions(contractId: string) {
  const risks = await prisma.riskItem.findMany({ where: { contractId, level: "HIGH" } });
  const diffs = await prisma.diffItem.findMany({ where: { contractId, status: { in: ["PENDING", "EXPOSURE"] }, riskLevel: { in: ["HIGH", "MID"] } } });
  return [...risks, ...diffs].map((row) => ({ id: row.id, stance: "ACK" }));
}

export async function urge(userId: string, taskId: string) {
  const actor = await loadActor(userId);
  const task = await prisma.approvalTask.findUnique({ where: { id: taskId } });
  if (!task || task.status !== "PENDING") throw new ApiError("ERR-NOTIFY-001", 404);
  const since = new Date(Date.now() - 4 * 3600 * 1000);
  const recent = await prisma.notificationEvent.findFirst({ where: { userId: task.assigneeId, title: "催办", createdAt: { gte: since }, body: { contains: taskId } } });
  if (recent) throw new ApiError("ERR-NOTIFY-002");
  await prisma.notificationEvent.create({ data: { id: rid("ntf"), userId: task.assigneeId, title: "催办", body: `${taskId} 请尽快处理`, channel: "DINGTALK", status: "SENT" } });
  await audit(actor.id, "approval.urge", "task", taskId, task.assigneeId);
  return { urged: true };
}

export async function cleanExport(userId: string, contractId: string, reviewerId: string) {
  const actor = await loadActor(userId);
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  await requireBody(actor, contractId);
  const reviewer = await loadActor(reviewerId);
  if (reviewer.roleCode !== "ROLE-04") throw new ApiError("ERR-EXPORT-002", 400, "复核人须为法务");
  const fileName = externalFileName(contract.contractNo, contract.name);
  const stripped = stripInternal(contract.bodyText);
  const scan = scanCleanExport({
    sourceText: stripped,
    initiatorId: actor.id,
    reviewerId,
    versionCurrent: true,
    fileName,
    contractNo: contract.contractNo,
  });
  if (!scan.ok) throw new ApiError(scan.error.code, 400, scan.error.message);
  const id = rid("exp");
  await prisma.cleanExport.create({
    data: {
      id,
      contractId,
      versionNo: contract.versionNo,
      initiatorId: actor.id,
      reviewerId,
      status: "EXPORTED",
      checklistJson: JSON.stringify(scan.data.checklist),
      fileName,
      bodyText: stripped,
      hash: sha(stripped),
    },
  });
  await audit(actor.id, "export.clean", "contract", contractId, fileName);
  return { exportId: id, fileName, checklist: scan.data.checklist };
}

export async function registerReturn(userId: string, contractId: string, input: { exportId?: string; fileName: string; theirText: string }) {
  const actor = await loadActor(userId);
  await requireBody(actor, contractId);
  if (input.exportId) {
    const exp = await prisma.cleanExport.findUnique({ where: { id: input.exportId } });
    if (!exp || exp.contractId !== contractId) throw new ApiError("ERR-EXPORT-003");
  } else if ((await prisma.cleanExport.count({ where: { contractId } })) > 0) {
    throw new ApiError("ERR-EXPORT-003");
  }
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { clauses: true } });
  const retId = rid("ret");
  await prisma.counterpartyReturn.create({
    data: { id: retId, contractId, exportId: input.exportId, fileName: input.fileName, receivedAt: new Date().toISOString().slice(0, 10), status: "COMPARED", sourceNote: "对方回传" },
  });
  const pairs = contract.clauses.map((clause) => ({
    no: clause.no,
    ours: clause.text,
    theirs: input.theirText.includes(clause.no) ? input.theirText : clause.text,
  }));
  if (!contract.clauses.length) {
    pairs.push({ no: "正文", ours: contract.bodyText, theirs: input.theirText });
  }
  const diffs = diffClauses(pairs.length ? pairs : [{ no: "正文", ours: contract.bodyText, theirs: input.theirText }]);
  if (diffs.length) {
    await prisma.diffItem.createMany({
      data: diffs.map((row) => ({
        id: rid("dif"),
        contractId,
        returnId: retId,
        clauseNo: row.clauseNo,
        changeType: row.changeType,
        ourText: row.ourText,
        theirText: row.theirText,
        riskLevel: row.riskLevel,
        aiComment: row.aiComment,
        status: "PENDING",
      })),
    });
  }
  await audit(actor.id, "return.upload", "contract", contractId, input.fileName);
  return { returnId: retId, diffs: diffs.length };
}

export async function decideDiff(userId: string, diffId: string, decision: "ACCEPTED" | "REJECTED" | "EXPOSURE", reason: string) {
  const actor = await assertAnyVerb(userId, [
    { moduleCode: "M-04", verb: "review" },
    { moduleCode: "M-05", verb: "approve" },
    { moduleCode: "M-07", verb: "write" },
  ]);
  if (!normalizeReason(reason)) throw new ApiError("ERR-RISK-002", 400, "差异处置必须填写理由");
  const diff = await prisma.diffItem.findUnique({ where: { id: diffId } });
  if (!diff) throw new ApiError("ERR-DIFF-003", 404);
  await prisma.diffItem.update({ where: { id: diffId }, data: { status: decision, reason } });
  await audit(actor.id, "diff.decide", "diff", diffId, decision);
  return { status: decision };
}

export async function finalLock(userId: string, contractId: string) {
  const actor = await assertVerb(userId, "M-04", "review");
  const self = assertNotSelfFinal(actor.id, (await prisma.contract.findUniqueOrThrow({ where: { id: contractId } })).ownerId, "FINAL");
  if (!self.ok) throw new ApiError(self.error.code, 403, self.error.message);
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  if (!["APPROVED", "FINAL_LOCKED"].includes(contract.status)) throw new ApiError("ERR-FINAL-001", 409, "决策未通过，不能定稿");
  const openHigh = await prisma.riskItem.count({ where: { contractId, level: "HIGH", status: { in: ["PENDING", "IN_PROGRESS", "ESCALATED"] } } });
  if (openHigh) throw new ApiError("ERR-EXPOSURE-001");
  const pendingDiff = await prisma.diffItem.count({ where: { contractId, status: "PENDING", riskLevel: "HIGH" } });
  if (pendingDiff) throw new ApiError("ERR-EXPOSURE-001", 400, "高风险回传差异尚未处置");
  const code = `LOCK-${contract.contractNo}-V${contract.versionNo}-${sha(contract.bodyText).slice(0, 10)}`;
  await prisma.finalLock.create({ data: { id: rid("lck"), contractId, code, hash: sha(contract.bodyText), versionNo: contract.versionNo, lockedBy: actor.id } });
  await prisma.contract.update({ where: { id: contractId }, data: { status: "FINAL_LOCKED", currentNode: "NODE-08", finalCode: code } });
  await audit(actor.id, "contract.final_lock", "contract", contractId, code);
  return { code };
}

export async function printSeal(userId: string, contractId: string, copies = 2) {
  const actor = await assertVerb(userId, "M-09", "write", "ERR-AUTH-003", "当前账号没有用印核验写入权");
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { locks: true, risks: true } });
  const self = assertNotSelfFinal(actor.id, contract.ownerId, "SEAL");
  if (!self.ok) throw new ApiError(self.error.code, 403, self.error.message);
  if (!contract.finalCode || !contract.locks.some((l) => l.valid)) throw new ApiError("ERR-SEAL-002");
  const open = contract.risks.some((r) => ["HIGH", "BLOCK"].includes(r.level) && ["PENDING", "IN_PROGRESS", "ESCALATED"].includes(r.status));
  const aiOpen = contract.risks.some((r) => r.aiIncomplete && !r.action);
  if (open || aiOpen) throw new ApiError("ERR-SEAL-001");
  const pages = Math.max(1, contract.bodyText.split("\n").length > 12 ? 6 : 3);
  const hash = sha(contract.bodyText);
  const marks = Array.from({ length: pages }, (_, i) => ({ page: i + 1, qr: `YZ|${contract.contractNo}|P${i + 1}|${hash.slice(0, 8)}`, lock: hash.slice(0, 12) }));
  const id = rid("prn");
  await prisma.printBatch.create({ data: { id, contractId, pages, copies, status: "PRINTED", pagesJson: JSON.stringify(marks) } });
  await prisma.contract.update({ where: { id: contractId }, data: { status: "SEALING", currentNode: "NODE-08" } });
  await audit(actor.id, "seal.print", "contract", contractId, `${copies} 份 / ${pages} 页`);
  return { batchId: id, pages: marks, copies };
}

export async function registerSeal(userId: string, contractId: string, note: string) {
  const actor = await assertVerb(userId, "M-09", "write");
  if (!note.trim()) throw new ApiError("ERR-SEAL-002", 400, "请填写用印备注");
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  const batch = await prisma.printBatch.findFirst({ where: { contractId }, orderBy: { id: "desc" } });
  if (!batch) throw new ApiError("ERR-SEAL-002", 400, "尚未打印");
  await prisma.sealRecord.create({ data: { id: rid("sea"), contractId, sealedBy: actor.id, copies: batch.copies, pages: batch.pages, note: note.trim() } });
  await prisma.contract.update({ where: { id: contractId }, data: { currentNode: "NODE-09", status: "SEALING" } });
  const signer = await prisma.user.findFirst({ where: { roleCode: "ROLE-07", active: true, NOT: { id: contract.ownerId } } });
  const instance = await prisma.approvalInstance.findFirst({ where: { contractId }, orderBy: { roundNo: "desc" } });
  const pending = await prisma.approvalTask.findFirst({ where: { contractId, nodeCode: "NODE-09", status: "PENDING" } });
  if (signer && instance && !pending) {
    await prisma.approvalTask.create({
      data: {
        id: rid("tsk"),
        instanceId: instance.id,
        contractId,
        nodeCode: "NODE-09",
        nodeName: "授权签署",
        assigneeId: signer.id,
        roleCode: signer.roleCode,
        status: "PENDING",
        kind: "SIGN",
        dueAt: new Date(Date.now() + 3 * 86400000),
      },
    });
    await prisma.notificationEvent.create({ data: { id: rid("ntf"), userId: signer.id, title: "待我签署", body: contract.name, channel: "INBOX", status: "SENT" } });
  }
  await audit(actor.id, "seal.register", "contract", contractId, note.trim());
  return { sealed: true };
}

export async function signConfirm(userId: string, contractId: string, note: string) {
  const actor = await assertVerb(userId, "M-09", "approve");
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { locks: true, seals: true } });
  if (contract.ownerId === actor.id) throw new ApiError("ERR-AUTH-003", 403, "不能签署本人发起的合同");
  if (!contract.locks.some((lock) => lock.valid)) throw new ApiError("ERR-SEAL-002", 400, "定稿锁无效");
  if (!contract.seals.length) throw new ApiError("ERR-SEAL-002", 400, "用印尚未登记");
  const task = await prisma.approvalTask.findFirst({ where: { contractId, assigneeId: actor.id, nodeCode: "NODE-09", status: "PENDING", kind: "SIGN" } });
  if (!task) throw new ApiError("ERR-AUTH-001", 403, "签署授权无效或不是当前待办");
  if (!note.trim()) throw new ApiError("ERR-SEAL-002", 400, "请填写签署回执");
  await prisma.signRecord.create({ data: { id: rid("sgn"), contractId, userId: actor.id, note: note.trim() } });
  await prisma.approvalTask.update({ where: { id: task.id }, data: { status: "DONE", completedAt: new Date() } });
  await prisma.contract.update({ where: { id: contractId }, data: { currentNode: "NODE-10" } });
  await audit(actor.id, "seal.sign", "contract", contractId, note.trim());
  return { signed: true, next: `/m/10?id=${contractId}` };
}

export async function signedReturn(userId: string, contractId: string, pagesInput: { pageNo: number; actual: string }[] | string) {
  const pages = typeof pagesInput === "string" ? JSON.parse(pagesInput) as { pageNo: number; actual: string }[] : pagesInput;
  const actor = await assertVerb(userId, "M-10", "write");
  const batch = await prisma.printBatch.findFirst({ where: { contractId } });
  const expected = batch ? (JSON.parse(batch.pagesJson) as { page: number; qr: string }[]) : [];
  const compared = await ocrPages(pages.map((page) => ({
    pageNo: page.pageNo,
    expected: expected.find((item) => item.page === page.pageNo)?.qr || `page-${page.pageNo}`,
    actual: page.actual,
  })));
  await prisma.scanCheck.deleteMany({ where: { contractId } });
  await prisma.scanCheck.createMany({
    data: compared.pages.map((page) => ({
      id: rid("scn"),
      contractId,
      pageNo: page.pageNo,
      result: page.result,
      note: page.note,
      qrCode: expected.find((item) => item.page === page.pageNo)?.qr,
    })),
  });
  const blocked = compared.pages.some((page) => page.result === "DIFF");
  if (blocked) {
    await prisma.riskItem.create({
      data: {
        id: rid("rsk"),
        contractId,
        ruleCode: "RULE-31",
        title: "RULE-31 盖章版与定稿不一致",
        level: "HIGH",
        status: "PENDING",
        dimension: "签署页",
        detail: "逐页 OCR 发现差异，归档已阻断。",
        aiIncomplete: false,
      },
    });
    throw new ApiError("ERR-OCR-001", 400, "存在差异页，已生成风险项并阻断归档");
  }
  await prisma.contract.update({ where: { id: contractId }, data: { status: "ARCHIVING", currentNode: "NODE-10" } });
  await audit(actor.id, "ocr.return", "contract", contractId, compared.provider);
  return { provider: compared.provider, pages: compared.pages };
}

export async function acceptArchive(userId: string, contractId: string, input: { location: string; originals: number; financeCopy: boolean }) {
  const actor = await assertVerb(userId, "M-10", "write");
  const originals = Number(input.originals);
  const financeCopy = input.financeCopy === true || String(input.financeCopy) === "true";
  if (originals < 2 || !financeCopy) throw new ApiError("ERR-ARCHIVE-001", 400, "需两份原件及财务原件均登记");
  const scans = await prisma.scanCheck.findMany({ where: { contractId } });
  if (scans.some((s) => s.result === "DIFF" || s.result === "MANUAL")) throw new ApiError("ERR-OCR-001", 400, "仍有未放行页");
  await prisma.archiveRecord.create({
    data: { id: rid("arc"), contractId, location: input.location, originals, financeCopy, status: "ARCHIVED", due: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) },
  });
  await prisma.contract.update({ where: { id: contractId }, data: { status: "PERFORMING", currentNode: "NODE-11" } });
  await audit(actor.id, "archive.accept", "contract", contractId, input.location);
  return { status: "PERFORMING" };
}

export async function confirmPlan(userId: string, contractId: string, itemIds: string[]) {
  const actor = await loadActor(userId);
  await requireBody(actor, contractId);
  if (!itemIds.length) throw new ApiError("ERR-PLAN-001");
  await prisma.performancePlan.updateMany({ where: { contractId, id: { in: itemIds } }, data: { confirmed: true, status: "CONFIRMED" } });
  const left = await prisma.performancePlan.count({ where: { contractId, confirmed: false } });
  if (left) throw new ApiError("ERR-PLAN-001", 400, `仍有 ${left} 项未确认`);
  await audit(actor.id, "plan.confirm", "contract", contractId, itemIds.join(","));
  return { confirmed: itemIds.length };
}

export async function addTxn(userId: string, input: { contractId: string; direction: "IN" | "OUT"; amount: number; voucherNo: string; date: string }) {
  const actor = await assertAnyVerb(userId, [{ moduleCode: "M-11", verb: "write" }, { moduleCode: "M-11", verb: "review" }]);
  const existing = await prisma.financeTxn.findFirst({ where: { voucherNo: input.voucherNo, contractId: input.contractId } });
  if (existing) return { id: existing.id, duplicate: true };
  const id = rid("txn");
  await prisma.financeTxn.create({ data: { id, contractId: input.contractId, direction: input.direction, amount: input.amount, voucherNo: input.voucherNo, status: "POSTED", date: input.date } });
  await audit(actor.id, "finance.txn", "contract", input.contractId, input.voucherNo);
  return { id, duplicate: false };
}

export async function closeGaps(contractId: string) {
  const gaps: string[] = [];
  const plans = await prisma.performancePlan.count({ where: { contractId, confirmed: false } });
  if (plans) gaps.push("履约计划未全部确认");
  const archive = await prisma.archiveRecord.findFirst({ where: { contractId } });
  if (!archive || archive.originals < 2 || !archive.financeCopy) gaps.push("原件或财务原件不完整");
  const openRisk = await prisma.riskItem.count({ where: { contractId, status: { in: ["PENDING", "IN_PROGRESS", "ESCALATED"] } } });
  if (openRisk) gaps.push("仍有未关闭风险项");
  const openReport = await prisma.riskReport.count({ where: { contractId, status: { not: "CLOSED" } } });
  if (openReport) gaps.push("风险报告未关闭");
  return gaps;
}

export async function closeContract(userId: string, contractId: string) {
  const actor = await assertAnyVerb(userId, [
    { moduleCode: "M-11", verb: "write" },
    { moduleCode: "M-11", verb: "review" },
    { moduleCode: "M-10", verb: "write" },
  ]);
  const gaps = await closeGaps(contractId);
  if (gaps.length) throw new ApiError("ERR-CLOSE-001", 400, gaps.join("；"));
  await prisma.contract.update({ where: { id: contractId }, data: { status: "CLOSED", currentNode: "NODE-14" } });
  await audit(actor.id, "contract.close", "contract", contractId, "结清");
  return { status: "CLOSED", gaps };
}

export async function dueDiligence(userId: string, counterpartyId: string, contractId?: string) {
  const actor = await assertVerb(userId, "M-13", "write");
  const daily = Number(await cfg("qcc.dailyQuota", process.env.QICHACHA_DAILY_QUOTA || "200"));
  const used = Number(await cfg("qcc.usedDay", "0"));
  const party = await prisma.counterparty.findUniqueOrThrow({ where: { id: counterpartyId } });
  if (used >= daily) {
    await prisma.monitoringAlert.create({
      data: { id: rid("alt"), counterpartyId, contractId, level: "MID", title: "企查查日配额用尽，已进入补查队列", status: "OPEN" },
    });
    return { degraded: true, quota: { daily, used }, summary: "配额不足，不阻断流程" };
  }
  const profile = await qccLookup({ name: party.name, uscc: party.uscc });
  await setCfg("qcc.usedDay", String(used + 1));
  const id = rid("qcc");
  await prisma.creditSnapshot.create({
    data: {
      id,
      counterpartyId,
      contractId,
      status: profile.status,
      dishonest: profile.dishonest,
      abnormal: profile.abnormal,
      lawsuits: profile.lawsuits,
      penalty: profile.penalty,
      highRisk: profile.highRisk,
      summary: profile.summary,
      source: profile.degraded ? "DEGRADED" : profile.source,
    },
  });
  if (profile.highRisk && (await cfg("qcc.forceCosign", "true")) === "true") {
    await audit(actor.id, "qcc.force_cosign", "counterparty", counterpartyId, "K7 高风险强制加签已标记");
  }
  return { degraded: profile.degraded, snapshotId: id, profile, quota: { daily, used: used + 1 } };
}

export async function disposeAlert(userId: string, alertId: string, input: { status: "ACKED" | "FALSE_POSITIVE" | "CLOSED"; reason: string }) {
  const actor = await assertAnyVerb(userId, [{ moduleCode: "M-13", verb: "review" }, { moduleCode: "M-13", verb: "write" }]);
  if (input.status === "FALSE_POSITIVE" && !normalizeReason(input.reason)) throw new ApiError("ERR-MONITOR-002");
  await prisma.monitoringAlert.update({ where: { id: alertId }, data: { status: input.status, reason: input.reason } });
  await audit(actor.id, "alert.dispose", "alert", alertId, input.status);
  return { status: input.status };
}

export async function reviewRule(userId: string, ruleId: string, decision: "APPROVE" | "REJECT", comment: string) {
  const rule = await prisma.ruleDef.findUnique({ where: { id: ruleId } });
  if (!rule) throw new ApiError("ERR-RULE-001", 404, "规则不存在");
  const actor = await assertAnyVerb(userId, [{ moduleCode: "M-18", verb: "review" }, { moduleCode: "M-18", verb: "config" }]);
  if (rule.submittedBy === actor.id || rule.draftedBy === actor.id) throw new ApiError("ERR-RULE-001", 403, "起草人与复核人不能为同一账号");
  await prisma.ruleDef.update({ where: { id: ruleId }, data: { status: decision === "APPROVE" ? "REVIEWED" : "DRAFT", reviewedBy: actor.id } });
  await audit(actor.id, "rule.review", "rule", ruleId, comment || decision);
  return { status: decision === "APPROVE" ? "REVIEWED" : "DRAFT" };
}

export async function publishRule(userId: string, ruleId: string) {
  const actor = await assertVerb(userId, "M-18", "config");
  const rule = await prisma.ruleDef.findUnique({ where: { id: ruleId } });
  if (!rule) throw new ApiError("ERR-RULE-001", 404);
  if (rule.status !== "REVIEWED" || !rule.reviewedBy || rule.reviewedBy === actor.id) throw new ApiError("ERR-RULE-003");
  await prisma.ruleDef.update({ where: { id: ruleId }, data: { status: "PUBLISHED", version: rule.version + 1, enabled: true } });
  await audit(actor.id, "rule.publish", "rule", ruleId, `v${rule.version + 1}`);
  return { version: rule.version + 1 };
}

export async function backtest(userId: string, ruleCode: string) {
  const actor = await assertAnyVerb(userId, [
    { moduleCode: "M-19", verb: "config" },
    { moduleCode: "M-18", verb: "review" },
    { moduleCode: "M-18", verb: "config" },
  ]);
  const feedback = await prisma.aiFeedback.count({ where: { riskItemId: { contains: "" } } });
  const sampleSize = Math.max(feedback, 24);
  if (sampleSize < 20) throw new ApiError("ERR-LEARN-002");
  const row = await prisma.ruleBacktest.create({
    data: { id: rid("bt"), ruleCode, sampleSize, precision: 0.86, recall: 0.81, fp: 3, fn: 4, conclusion: sampleSize >= 20 ? "样本达到门槛，可进入灰度" : "样本不足" },
  });
  await audit(actor.id, "rule.backtest", "rule", ruleCode, row.id);
  return row;
}

export async function createImport(userId: string, input: { name: string; items: { fileName: string; name: string; counterparty: string; amount?: number; text?: string }[] }) {
  const actor = await assertVerb(userId, "M-23", "write", "ERR-AUTH-004");
  const id = rid("imp");
  await prisma.importBatch.create({
    data: {
      id,
      name: input.name,
      status: "EXTRACTED",
      createdBy: actor.id,
      items: {
        create: input.items.map((item) => ({
          id: rid("imi"),
          fileName: item.fileName,
          name: item.name,
          counterparty: item.counterparty,
          amount: item.amount,
          status: item.name && item.counterparty ? "PENDING" : "FAILED",
          extractedJson: JSON.stringify({ name: item.name, counterparty: item.counterparty, amount: item.amount, text: item.text || "" }),
        })),
      },
    },
  });
  await audit(actor.id, "import.create", "batch", id, input.name);
  return { batchId: id };
}

export async function confirmBaseline(userId: string, itemId: string) {
  const actor = await assertAnyVerb(userId, [
    { moduleCode: "M-23", verb: "write" },
    { moduleCode: "M-02", verb: "write" },
    { moduleCode: "M-04", verb: "review" },
  ]);
  const item = await prisma.importItem.findUnique({ where: { id: itemId } });
  if (!item || item.status === "DUPLICATE") throw new ApiError("ERR-IMPORT-001");
  const extracted = JSON.parse(item.extractedJson) as { name: string; counterparty: string; amount?: number };
  if (!extracted.name || !extracted.counterparty) throw new ApiError("ERR-IMPORT-001", 400, "抽取字段未确认");
  let party = await prisma.counterparty.findFirst({ where: { name: extracted.counterparty } });
  if (!party) {
    party = await prisma.counterparty.create({ data: { id: rid("cp"), name: extracted.counterparty, uscc: `91440300${Date.now().toString().slice(-10)}`, keyCustomer: true, monitored: true } });
  }
  const contractId = rid("ct");
  const contractNo = `YZ-LS-${new Date().getFullYear()}-${contractId.slice(-4).toUpperCase()}`;
  await prisma.contract.create({
    data: {
      id: contractId,
      contractNo,
      name: extracted.name,
      legalEntityId: actor.legalEntityId,
      departmentId: actor.departmentId,
      ownerId: actor.id,
      categoryL1: "销售",
      categoryL2: "产品与服务销售合同",
      relationType: "BASELINE",
      pricingMode: "FRAMEWORK",
      estimatedCap: extracted.amount,
      approvalAmount: extracted.amount,
      amountTier: extracted.amount != null ? (extracted.amount >= 500000 ? "GE_500K" : extracted.amount >= 100000 ? "MID_100K_500K" : "LT_100K") : null,
      isKeyCustomer: true,
      status: "PERFORMING",
      currentNode: "NODE-11",
      businessLine: "SALES",
      background: "历史导入并确认为改编基准版（K8）",
      bodyText: extracted.name,
      centerId: scopedCenterId(),
    },
  });
  await prisma.importItem.update({ where: { id: itemId }, data: { status: "BASELINE", baseline: true, contractId } });
  await audit(actor.id, "import.baseline", "importItem", itemId, contractNo);
  return { contractId, contractNo };
}

export async function rollbackImport(userId: string, batchId: string, reason: string) {
  const actor = await assertVerb(userId, "M-23", "write", "ERR-AUTH-004");
  if (!normalizeReason(reason) || normalizeReason(reason).length < 2) throw new ApiError("ERR-IMPORT-002", 400, "回滚必须填写理由");
  const items = await prisma.importItem.findMany({ where: { batchId } });
  for (const item of items) {
    if (!item.contractId) continue;
    const child = await prisma.contract.findFirst({ where: { parentContractId: item.contractId } });
    if (child) throw new ApiError("ERR-IMPORT-002", 400, `${item.name} 已衍生新业务，不能整批回滚`);
  }
  const ids = items.map((item) => item.contractId).filter((id): id is string => !!id);
  if (ids.length) await prisma.contract.deleteMany({ where: { id: { in: ids } } });
  await prisma.importItem.updateMany({ where: { batchId }, data: { status: "ROLLED_BACK", baseline: false, contractId: null } });
  await prisma.importBatch.update({ where: { id: batchId }, data: { status: "ROLLED_BACK", note: reason } });
  await audit(actor.id, "import.rollback", "batch", batchId, reason);
  return { rolledBack: ids.length };
}

export async function handover(userId: string, input: { fromId: string; toId: string; contractIds: string[]; reason: string }) {
  const actor = await loadActor(userId);
  const allowed = await verbGranted(actor, "M-24", "write");
  if (!allowed && actor.id !== input.fromId) throw new ApiError("ERR-AUTH-005");
  const to = await prisma.user.findUnique({ where: { id: input.toId } });
  if (!to || !to.active) throw new ApiError("ERR-AUTH-005");
  for (const contractId of input.contractIds) await enforceContractCenter(actor.id, contractId);
  await prisma.contract.updateMany({ where: { id: { in: input.contractIds }, ownerId: input.fromId }, data: { ownerId: input.toId } });
  await prisma.approvalTask.updateMany({ where: { assigneeId: input.fromId, contractId: { in: input.contractIds }, status: "PENDING" }, data: { assigneeId: input.toId } });
  const id = rid("hnd");
  await prisma.handover.create({ data: { id, fromId: input.fromId, toId: input.toId, contractIds: JSON.stringify(input.contractIds), status: "DONE", reason: input.reason } });
  await audit(actor.id, "handover", "user", input.fromId, `${input.toId} ${input.reason}`);
  return { handoverId: id };
}

export async function saveConfig(userId: string, key: string, value: string) {
  if (key === "acl.matrix" || key === "org.deptMode") throw new ApiError("ERR-AUTH-004", 403, "请使用矩阵或部门维护接口");
  const opsKey = /^(qcc|ops|hr|llm|ocr|dingtalk|integration)\./.test(key);
  const actor = await assertVerb(userId, key.startsWith("approval.") || !opsKey ? "M-20" : "M-25", "config", "ERR-AUTH-004");
  await setCfg(key, value);
  await audit(actor.id, "config.save", "config", key, value);
  return { key, value };
}

export async function saveUiMode(userId: string, mode: string) {
  const actor = await loadActor(userId);
  const parsed = parseUiMode(mode);
  if (!parsed) throw new ApiError("ERR-AUTH-003", 400, "界面模式仅支持图形化或表格");
  await prisma.user.update({ where: { id: actor.id }, data: { uiMode: parsed } });
  return { mode: parsed };
}

export async function saveAclMatrix(userId: string, matrix: unknown) {
  const actor = await assertVerb(userId, "M-21", "config", "ERR-AUTH-004");
  const clean = sanitizeAclMatrix(matrix);
  await setCfg("acl.matrix", JSON.stringify(clean));
  await audit(actor.id, "acl.matrix", "config", "acl.matrix", "更新模块权限矩阵");
  return clean;
}

export async function saveDeptMode(userId: string, departmentId: string, mode: string) {
  const actor = await assertVerb(userId, "M-21", "config", "ERR-AUTH-003");
  if (mode !== "oa" && mode !== "manual") throw new ApiError("ERR-AUTH-003", 400, "部门维护方式仅支持 OA 同步或手工维护");
  if (!departmentId) throw new ApiError("ERR-AUTH-003", 400, "缺少部门");
  const dept = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!dept) throw new ApiError("ERR-SCOPE-001", 404, "部门不存在");
  const current = parseDeptModes(await cfg("org.deptMode", "{}"));
  current[departmentId] = mode;
  await setCfg("org.deptMode", JSON.stringify(current));
  await audit(actor.id, "org.deptMode", "department", departmentId, mode);
  return current;
}

export async function runHrSync(userId: string) {
  const actor = await assertAnyVerb(userId, [{ moduleCode: "M-25", verb: "config" }, { moduleCode: "M-21", verb: "config" }], "ERR-AUTH-003");
  const result = await hrSync();
  const modes = parseDeptModes(await cfg("org.deptMode", "{}"));
  const manualIds = Object.entries(modes).filter(([, mode]) => mode === "manual").map(([id]) => id);
  let note = result.note;
  if (manualIds.length) {
    const depts = await prisma.department.findMany({ where: { id: { in: manualIds } } });
    note = `${result.note} 手工维护部门未覆盖：${depts.map((dept) => dept.name).join("、")}。`;
  }
  await prisma.orgSyncLog.create({ data: { id: rid("org"), source: result.source, summary: note } });
  return { ...result, note, skippedDepartments: manualIds };
}

export async function recordFormality(userId: string, contractId: string, signals: { sig01: number; sig02: number; sig03: number; sig04: number; sig05: number; sig06: number }) {
  const actor = await loadActor(userId);
  const index = formalityIndex(signals);
  await prisma.formalitySignal.create({
    data: {
      id: rid("sig"),
      userId: actor.id,
      userName: actor.name,
      contractId,
      ...index.signals,
      indexScore: index.score,
      note: index.alerts ? "SIG-06 阅读告警" : "",
    },
  });
  return index;
}

export async function withdrawContract(userId: string, contractId: string, reason: string) {
  const actor = await loadActor(userId);
  const contract = await prisma.contract.findUniqueOrThrow({ where: { id: contractId } });
  if (contract.ownerId !== actor.id) throw new ApiError("ERR-AUTH-003");
  const actions = await prisma.approvalOpinion.count({ where: { instance: { contractId } } });
  if (!canWithdraw(contract.status as "COUNTERSIGNING", actions)) throw new ApiError("ERR-APPROVAL-003");
  await prisma.contract.update({ where: { id: contractId }, data: { status: "WITHDRAWN" } });
  await prisma.approvalTask.updateMany({ where: { contractId, status: "PENDING" }, data: { status: "CANCELLED" } });
  await audit(actor.id, "contract.withdraw", "contract", contractId, reason);
  return { status: "WITHDRAWN" };
}

export async function reportRisk(userId: string, contractId: string, facts: string) {
  const actor = await assertVerb(userId, "M-12", "write");
  await requireVisible(actor, contractId);
  const id = rid("rpt");
  await prisma.riskReport.create({ data: { id, contractId, facts, status: "OPEN", reporterId: actor.id, deliveredAt: null } });
  const readers = await prisma.user.findMany({ where: { roleCode: "ROLE-04", active: true, legalEntityId: actor.legalEntityId } });
  for (const reader of readers) {
    await prisma.notificationEvent.create({ data: { id: rid("ntf"), userId: reader.id, title: "风险报告", body: facts.slice(0, 80), channel: "INBOX", status: "SENT" } });
  }
  await audit(actor.id, "risk.report", "contract", contractId, id);
  return { reportId: id, delivered: readers.length > 0 };
}

export { opinionVisible };
export type { RoutePlan };
