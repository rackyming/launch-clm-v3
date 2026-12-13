import { describe, expect, it } from "vitest";
import { checkAmountConsistency, parseChineseAmount, resolveApprovalAmount, tierOf } from "./amount";
import { scanCleanExport, stripInternal } from "./clean-export";
import { diffClauses, unresolvedExposure } from "./diff";
import { checkDisposalGate, checkReadGate, normalizeReason } from "./gates";
import { formalityIndex, textSimilarity } from "./formality";
import { evaluateK1 } from "./k1";
import { accessLevel, assertBusinessApproval, redactContract } from "./permissions";
import { planRoute } from "./route";
import { screenContract } from "./rules";
import { canWithdraw, transition } from "./state";
import { buildGeo, regionOf } from "./geo";
import { cellLocked, defaultAclMatrix, parseDeptModes, readAclMatrix, sanitizeAclMatrix, visibleModuleCodes } from "./acl-matrix";
import { flowHorizon, flowNodeState, opinionCaption, urgencyOf } from "./flow-view";
import { resolveUiMode } from "./ui-mode";
import { countersignGate, judgeBallots, opinionVisible } from "./vote";

const actor = (role: string, id = "u1") => ({
  id,
  roleCode: role,
  departmentId: "d-sales",
  legalEntityId: "le-yz",
  bodyGrantUntil: null,
});

const contract = {
  id: "c1",
  ownerId: "owner",
  departmentId: "d-sales",
  legalEntityId: "le-yz",
  assigneeIds: ["owner"],
};

describe("K2 amount tiers", () => {
  it("splits at 10万 and 50万 inclusive boundaries", () => {
    expect(tierOf(99_999.99)).toBe("LT_100K");
    expect(tierOf(100_000)).toBe("MID_100K_500K");
    expect(tierOf(499_999.99)).toBe("MID_100K_500K");
    expect(tierOf(500_000)).toBe("GE_500K");
  });

  it("routes framework and share contracts by the estimated cap, never as zero", () => {
    const missing = resolveApprovalAmount({ pricingMode: "FRAMEWORK", estimatedCap: null });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("ERR-ROUTE-002");

    const cap = resolveApprovalAmount({ pricingMode: "FRAMEWORK", estimatedCap: 3_860_000 });
    expect(cap.ok).toBe(true);
    if (cap.ok) {
      expect(cap.data.amount).toBe(3_860_000);
      expect(cap.data.tier).toBe("GE_500K");
      expect(cap.data.basis).toContain("RT-09");
    }
  });

  it("uses cumulative amount for amendments", () => {
    const result = resolveApprovalAmount({
      pricingMode: "FIXED",
      relationType: "AMENDMENT",
      parentApprovalAmount: 200_000,
      cumulativeDelta: 86_000,
    });
    expect(result.ok && result.data.tier).toBe("MID_100K_500K");
    expect(result.ok && result.data.amount).toBe(286_000);
  });

  it("parses Chinese uppercase and checks three-way consistency", () => {
    expect(parseChineseAmount("人民币贰拾捌万陆仟元整")).toBe(286_000);
    expect(parseChineseAmount("叁佰捌拾陆万元整")).toBe(3_860_000);
    const ok = checkAmountConsistency({
      lower: 286_000,
      upperText: "贰拾捌万陆仟元整",
      lineAmounts: [200_000, 86_000],
    });
    expect(ok.consistent).toBe(true);
    const bad = checkAmountConsistency({ lower: 286_000, upperText: "贰拾万元整", lineAmounts: [100] });
    expect(bad.consistent).toBe(false);
  });
});

describe("route matrix", () => {
  it("sends sales ≥50万 to the sales group then the chairman", () => {
    const plan = planRoute({
      categoryL1: "销售",
      categoryL2: "产品与服务销售合同",
      pricingMode: "FRAMEWORK",
      estimatedCap: 3_860_000,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.line).toBe("SALES");
    expect(plan.data.decisionLayer).toContain("董事长");
    expect(plan.data.triggered).toEqual(expect.arrayContaining(["RT-05", "RT-09", "RT-06"]));
  });

  it("stops procurement under 10万 at the department director", () => {
    const plan = planRoute({
      categoryL1: "采购",
      categoryL2: "服务类采购合同",
      pricingMode: "FIXED",
      originalAmount: 86_400,
    });
    expect(plan.ok && plan.data.tier).toBe("LT_100K");
    expect(plan.ok && plan.data.decisionLayer).toContain("部门总监");
    expect(plan.ok && plan.data.nodes.join(" ")).not.toContain("HIMT");
  });

  it("keeps the decision layer when K1 shortens countersign", () => {
    const k1 = evaluateK1({
      keyCustomer: true,
      whitelistActive: true,
      changedFields: ["amount", "quantity", "term"],
      baselineAmount: 3_420_000,
      nextAmount: 3_860_000,
      highRiskCount: 0,
      blockCount: 0,
      qccHighRisk: false,
      exemptionEnabled: true,
      baselineIsAdaptationBase: true,
    });
    const plan = planRoute({
      categoryL1: "销售",
      categoryL2: "产品与服务销售合同",
      pricingMode: "FRAMEWORK",
      estimatedCap: 3_860_000,
      k1,
    });
    expect(k1.eligible).toBe(true);
    expect(k1.owner).toBe("FINANCE");
    expect(plan.ok && plan.data.countersignMode).toBe("SIMPLE");
    expect(plan.ok && plan.data.decisionLayer).toContain("董事长");
    expect(plan.ok && plan.data.triggered).toContain("RT-15");
  });

  it("routes an in-limit framework order to the manager only", () => {
    const plan = planRoute({
      categoryL1: "销售",
      categoryL2: "产品与服务销售合同",
      pricingMode: "FIXED",
      originalAmount: 198_000,
      relationType: "FRAMEWORK_ORDER",
      frameworkRemaining: 500_000,
      clauseDeviatedFromFramework: false,
    });
    expect(plan.ok && plan.data.triggered).toContain("RT-20");
    expect(plan.ok && plan.data.nodes).toEqual(["经办人确认", "部门经理审阅"]);
  });
});

describe("K1", () => {
  const base = {
    keyCustomer: true,
    whitelistActive: true,
    changedFields: ["term"],
    baselineAmount: 420_000,
    nextAmount: 450_000,
    highRiskCount: 0,
    blockCount: 0,
    qccHighRisk: false,
    exemptionEnabled: true,
    baselineIsAdaptationBase: true,
  };
  it("fails closed when any condition or the exemption switch is missing", () => {
    expect(evaluateK1({ ...base, changedFields: ["liabilityClause"] }).eligible).toBe(false);
    expect(evaluateK1({ ...base, nextAmount: 80_000 }).eligible).toBe(false);
    expect(evaluateK1({ ...base, highRiskCount: 1 }).eligible).toBe(false);
    expect(evaluateK1({ ...base, exemptionEnabled: false }).eligible).toBe(false);
    expect(evaluateK1({ ...base, baselineIsAdaptationBase: false }).failed.join()).toContain("基准版");
  });
});

describe("K3 votes and countersign", () => {
  const member = (id: string, vote: "APPROVE" | "REJECT" | "VETO" | null, isChair = false, recused = false) => ({
    userId: id,
    vote,
    isChair,
    recused,
  });

  it("passes only when the majority and the chair both approve", () => {
    const result = judgeBallots(
      [member("a", "APPROVE"), member("b", "APPROVE"), member("chair", "APPROVE", true)],
      "GROUP",
    );
    expect(result.status).toBe("PASS");
  });

  it("escalates when the chair dissents without a veto, and vetoes immediately", () => {
    expect(
      judgeBallots([member("a", "APPROVE"), member("b", "APPROVE"), member("chair", "REJECT", true)], "GROUP").status,
    ).toBe("ESCALATE");
    expect(
      judgeBallots([member("a", null), member("b", "APPROVE"), member("chair", "VETO", true)], "GROUP").status,
    ).toBe("VETO");
  });

  it("does not auto-approve a timeout and excludes recusals", () => {
    const pending = judgeBallots(
      [member("a", "APPROVE"), member("b", null), member("chair", "APPROVE", true)],
      "GROUP",
    );
    expect(pending.status).toBe("PENDING");
    const recused = judgeBallots(
      [member("a", "APPROVE"), member("b", null, false, true), member("chair", "APPROVE", true)],
      "GROUP",
    );
    expect(recused.status).toBe("PASS");
    expect(recused.eligible).toBe(2);
  });

  it("escalates a tied HIMT vote to the chairman", () => {
    const result = judgeBallots([member("a", "APPROVE"), member("b", "REJECT")], "HIMT");
    expect(result.status).toBe("ESCALATE");
  });

  it("hides peer countersign opinions until everyone has submitted", () => {
    expect(countersignGate([{ userId: "a", conclusion: "AGREE" }, { userId: "b", conclusion: null }]).ok).toBe(false);
    expect(
      opinionVisible({
        kind: "COUNTERSIGN",
        viewerId: "a",
        authorId: "b",
        viewerSubmitted: true,
        allSubmitted: false,
      }),
    ).toBe(false);
    expect(
      opinionVisible({
        kind: "GROUP",
        viewerId: "a",
        authorId: "b",
        viewerSubmitted: false,
        allSubmitted: false,
      }),
    ).toBe(false);
  });
});

describe("K6 gates and formality", () => {
  it("blocks agree until the background is open and the timer is met", () => {
    expect(checkReadGate({ elapsedMs: 9_000, contextExpanded: true }).ok).toBe(false);
    expect(checkReadGate({ elapsedMs: 15_000, contextExpanded: false }).ok).toBe(false);
    expect(checkReadGate({ elapsedMs: 15_000, contextExpanded: true }).ok).toBe(true);
  });

  it("rejects empty reasons, copy-paste reasons, batch disposal, and unread misses", () => {
    const bad = checkDisposalGate({
      hits: [
        { id: "a", level: "HIGH", action: "ACCEPT", reason: "同意" },
        { id: "b", level: "MID", action: "FIXED", reason: "同意" },
        { id: "c", level: "MID", action: null, reason: "  " },
      ],
      nonHits: [{ id: "n1", read: false }, { id: "n2", read: true }],
      batch: true,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.gaps.length).toBeGreaterThan(2);
    const good = checkDisposalGate({
      hits: [
        { id: "a", level: "HIGH", action: "ACCEPT", reason: "对方拒绝修改延迟付款违约金，法务授权接受并限制损失上限。" },
        { id: "b", level: "MID", action: "FIXED", reason: "已在 v4 补入逾期付款违约金条款。" },
      ],
      nonHits: [{ id: "n1", read: true }, { id: "n2", read: true }],
      batch: false,
    });
    expect(good.ok).toBe(true);
    expect(normalizeReason("  a \n a ")).toBe("a a");
  });

  it("weights SIG-01 through SIG-05 and keeps SIG-06 as an alert", () => {
    const quiet = formalityIndex({ sig01: 0, sig02: 0, sig03: 0, sig04: 0, sig05: 0, sig06: 0.9 });
    expect(quiet.score).toBe(0);
    expect(quiet.alerts).toBe(1);
    const loud = formalityIndex({ sig01: 1, sig02: 1, sig03: 1, sig04: 1, sig05: 1, sig06: 0 });
    expect(loud.score).toBe(1);
    expect(textSimilarity("已阅同意", "已阅同意")).toBe(1);
  });
});

describe("permissions, clean export, diff, rules, state", () => {
  it("gives IT no body and blocks config roles from approving", () => {
    expect(accessLevel(actor("ROLE-12", "it"), contract)).toBe("REDACTED");
    expect(accessLevel({ ...actor("ROLE-12", "it"), bodyGrantUntil: new Date(Date.now() + 60_000) }, contract)).toBe("FULL");
    expect(accessLevel(actor("ROLE-01", "owner"), { ...contract, ownerId: "owner", assigneeIds: ["owner"] })).toBe("FULL");
    expect(accessLevel(actor("ROLE-01", "other"), contract)).toBe("NONE");
    expect(assertBusinessApproval(actor("ROLE-11")).ok).toBe(false);
    expect(assertBusinessApproval(actor("ROLE-04")).ok).toBe(true);
    const redacted = redactContract("REDACTED", { bodyText: "机密", approvalAmount: 10, originalAmount: 10, estimatedCap: 10 });
    expect(redacted.approvalAmount).toBeNull();
    expect(redacted.bodyText).toContain("无正文权");
    expect(accessLevel(actor("ROLE-04"), { ...contract, departmentId: "d-other" }, new Date(), "DEPARTMENT")).toBe("NONE");
    expect(accessLevel(actor("ROLE-04"), contract, new Date(), "DEPARTMENT")).toBe("FULL");
    expect(accessLevel(actor("ROLE-04"), { ...contract, legalEntityId: "le-other" })).toBe("NONE");
    expect(accessLevel(actor("ROLE-04"), { ...contract, legalEntityId: "le-other" }, new Date(), null, true)).toBe("FULL");
    expect(accessLevel(actor("ROLE-12"), contract, new Date(), "ENTITY", true)).toBe("REDACTED");
    expect(accessLevel(actor("ROLE-01"), contract, new Date(), "ASSIGNED", true)).toBe("NONE");
  });

  it("blocks a clean export that still contains internal residue or a same-person review", () => {
    const dirty = scanCleanExport({
      sourceText: "正文 [RISK]内部风险意见[/RISK]",
      initiatorId: "a",
      reviewerId: "b",
      versionCurrent: true,
      fileName: "YZ-1_清洁版.docx",
      contractNo: "YZ-1",
    });
    expect(dirty.ok).toBe(false);
    const same = scanCleanExport({
      sourceText: "干净正文",
      initiatorId: "a",
      reviewerId: "a",
      versionCurrent: true,
      fileName: "YZ-1_清洁版.docx",
      contractNo: "YZ-1",
    });
    expect(same.ok).toBe(false);
    const clean = scanCleanExport({
      sourceText: stripInternal("正文 [RISK]内部[/RISK] 结尾"),
      initiatorId: "a",
      reviewerId: "b",
      versionCurrent: true,
      fileName: "YZ-1_清洁版.docx",
      contractNo: "YZ-1",
    });
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.data.checklist).toHaveLength(7);
  });

  it("rates counterparty clause changes and carries unresolved exposure", () => {
    const rows = diffClauses([
      { no: "4.3", ours: "甲方应于每季度结束后 30 日内支付", theirs: "甲方应于每季度结束后 60 日内支付" },
      { no: "8.3", ours: "每逾期一日按未付金额的万分之五支付违约金", theirs: "" },
      { no: "2.1", ours: "", theirs: "服务网点见附件三《服务网点清单》" },
    ]);
    expect(rows.map((r) => r.changeType)).toEqual(["MODIFY", "DELETE", "ADD"]);
    expect(rows[0].riskLevel).toBe("HIGH");
    expect(rows[1].riskLevel).toBe("HIGH");
    const open = unresolvedExposure(rows.map((r) => ({ status: "PENDING", riskLevel: r.riskLevel })));
    expect(open.length).toBeGreaterThan(0);
  });

  it("hits the imbalance rule and degrades without treating a timeout as no-risk", () => {
    const text = "甲方比亚迪汽车工业有限公司，乙方深圳市元征科技股份有限公司。乙方迟延提供维保服务的，每逾期一日按年度服务费的 0.5% 支付违约金。甲方应于 30 日内付款。质保期 6 个月。验收由甲方组织。发票按实开具。";
    const hit = screenContract({
      text,
      ourName: "深圳市元征科技股份有限公司",
      counterpartyName: "比亚迪汽车工业有限公司",
      categoryL1: "销售",
      categoryL2: "合同补充协议",
      pricingMode: "FIXED",
      approvalAmount: 286_000,
      amountConsistent: true,
      qccHighRisk: false,
    });
    expect(hit.findings.some((f) => f.ruleCode === "RULE-23" && f.level === "HIGH")).toBe(true);
    expect(hit.findings.some((f) => f.ruleCode === "RULE-09")).toBe(true);

    const degraded = screenContract(
      {
        text: "甲方甲公司，乙方深圳市元征科技股份有限公司。付款、质保、验收、发票、违约均已约定，且甲方逾期付款违约金按日万分之五。",
        ourName: "深圳市元征科技股份有限公司",
        counterpartyName: "甲公司",
        categoryL1: "采购",
        categoryL2: "服务类采购合同",
        pricingMode: "FIXED",
        approvalAmount: 10_000,
        amountConsistent: true,
      },
      { findings: [], degraded: true, reason: "timeout" },
    );
    expect(degraded.degradedRules.length).toBeGreaterThan(0);
    expect(degraded.findings.some((f) => f.aiIncomplete)).toBe(true);
  });

  it("opens the first visit in graphical mode and keeps a device choice ahead of the account field", () => {
    expect(resolveUiMode({})).toBe("visual");
    expect(resolveUiMode({ cookie: null, stored: null })).toBe("visual");
    expect(resolveUiMode({ stored: "table" })).toBe("table");
    expect(resolveUiMode({ cookie: "visual", stored: "table" })).toBe("visual");
    expect(resolveUiMode({ cookie: "nope", stored: "nope" })).toBe("visual");
  });

  it("locks review and approval cells for configuration and operations roles", () => {
    expect(cellLocked("ROLE-11", "review")).toBe(true);
    expect(cellLocked("ROLE-11", "approve")).toBe(true);
    expect(cellLocked("ROLE-12", "approve")).toBe(true);
    expect(cellLocked("ROLE-12", "read")).toBe(false);
    expect(cellLocked("ROLE-06", "approve")).toBe(false);
    const defaults = defaultAclMatrix();
    expect(defaults["ROLE-11"]["M-05"].review).toBe(false);
    expect(defaults["ROLE-11"]["M-05"].approve).toBe(false);
    expect(defaults["ROLE-12"]["M-05"].approve).toBe(false);
    expect(defaults["ROLE-06"]["M-05"].approve).toBe(true);
    expect(defaults["ROLE-01"]["M-02"].write).toBe(true);
    const forced = sanitizeAclMatrix({
      "ROLE-12": { "M-05": { read: true, write: false, review: true, approve: true, config: false } },
    });
    expect(forced["ROLE-12"]["M-05"].review).toBe(false);
    expect(forced["ROLE-12"]["M-05"].approve).toBe(false);
    expect(forced["ROLE-12"]["M-05"].read).toBe(true);
    const parsed = readAclMatrix(JSON.stringify({ "ROLE-11": { "M-21": { review: true, approve: true, config: true } } }));
    expect(parsed["ROLE-11"]["M-21"].review).toBe(false);
    expect(parsed["ROLE-11"]["M-21"].approve).toBe(false);
    expect(parsed["ROLE-11"]["M-21"].config).toBe(true);
    expect(parseDeptModes('{"d-legal":"manual","d-sales":"oa","bad":"x"}')).toEqual({ "d-legal": "manual", "d-sales": "oa" });
    const matrix = defaultAclMatrix();
    expect(visibleModuleCodes(matrix, "ROLE-01", "USER")).toHaveLength(9);
    expect(visibleModuleCodes(matrix, "ROLE-04", "USER")).toHaveLength(7);
    expect(visibleModuleCodes(matrix, "ROLE-10", "USER")).toHaveLength(25);
    expect(visibleModuleCodes(matrix, "NONE", "SUPER_ADMIN")).toHaveLength(25);
    expect(visibleModuleCodes(matrix, "NONE", "CENTER_ADMIN")).toEqual(["M-01", "M-16", "M-21", "M-25"]);
    expect(regionOf("集团总部 深圳市元征科技股份有限公司")).toBe("south");
    expect(regionOf("")).toBe("unassigned");
    const geo = buildGeo([], new Date("2026-12-13T00:00:00+08:00"));
    expect(geo.nodes.every((node) => node.count === 0)).toBe(true);
    expect(geo.flows).toEqual([]);
    expect(geo.spark).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(geo.unassigned).toBe(0);
    expect(sanitizeAclMatrix({ "ROLE-11": { "M-05": { review: true, approve: true } } })["ROLE-11"]["M-05"].approve).toBe(false);
  });

  it("hides countersign text and classifies approval nodes and urgency", () => {
    const secret = "只有提交后才能看到的理由";
    expect(opinionCaption({ hidden: true, conclusion: "AGREE", reason: secret })).toBe("意见不可见");
    expect(opinionCaption({ hidden: true, conclusion: "AGREE", reason: secret }).includes(secret)).toBe(false);
    expect(opinionCaption(null, true)).toBe("待审");
    expect(opinionCaption({ hidden: false, conclusion: "AGREE", reason: "口径一致" })).toBe("同意 · 口径一致");
    expect(flowNodeState({ index: 4, currentIndex: 4, hasTasks: true, pending: true, allDone: false })).toBe("current");
    expect(flowNodeState({ index: 2, currentIndex: 4, hasTasks: true, pending: false, allDone: true })).toBe("done");
    expect(flowNodeState({ index: 6, currentIndex: 4, hasTasks: false, pending: false, allDone: false })).toBe("upcoming");
    expect(flowHorizon(4, [2, 4], 14)).toBe(5);
    expect(flowHorizon(10, [], 14)).toBe(11);
    expect(urgencyOf({ dueAt: new Date(Date.now() - 1000).toISOString(), urgent: false })).toBe("overdue");
    expect(urgencyOf({ dueAt: null, urgent: true })).toBe("urgent");
    expect(urgencyOf({ dueAt: new Date(Date.now() + 3600000).toISOString(), urgent: false })).toBe("soon");
    expect(urgencyOf({ dueAt: new Date(Date.now() + 48 * 3600000).toISOString(), urgent: false })).toBe("normal");
  });

  it("follows the contract state machine and blocks a late withdrawal", () => {
    expect(transition("FIELD_CONFIRMING", "SUBMIT")).toBe("SCREENING");
    expect(transition("SCREENING", "SCREEN_DONE")).toBe("COUNTERSIGNING");
    expect(transition("BUSINESS_REVIEW", "BUSINESS_UP")).toBe("DECIDING");
    expect(transition("DECIDING", "DECIDE_VETO")).toBe("REJECTED");
    expect(transition("APPROVED", "FINAL_LOCK")).toBe("FINAL_LOCKED");
    expect(transition("CLOSED", "DECIDE_PASS")).toBeNull();
    expect(canWithdraw("COUNTERSIGNING", 0)).toBe(true);
    expect(canWithdraw("DECIDING", 2)).toBe(false);
  });
});
