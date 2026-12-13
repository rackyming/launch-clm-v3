import { describe, expect, it } from "vitest";
import { buildSixDomains, isFalsePositiveFeedback, requiredFieldGap, type DomainFacts, type DomainRow } from "./six-domains";

const now = new Date("2026-12-13T02:00:00.000Z");

function row(patch: Partial<DomainRow> = {}): DomainRow {
  return {
    contractId: "c1",
    amount: 0,
    amountTier: null,
    stage: "review",
    state: "normal",
    dwellDays: 1,
    createdAt: now.toISOString(),
    pending: false,
    highOpen: 0,
    midOpen: 0,
    lowOpen: 0,
    departmentId: "d",
    departmentName: "销售市场部",
    assigneeId: "u",
    assigneeName: "甲",
    centerId: "center",
    centerName: "集团总部",
    archiveLate: false,
    partyAlert: false,
    missingRequired: false,
    falsePositive: false,
    formalityFast: false,
    formalityLowRead: false,
    pendingSeal: false,
    financeAbnormal: false,
    minConfidence: null,
    ...patch,
  };
}

function facts(patch: Partial<DomainFacts> = {}): DomainFacts {
  return {
    now,
    rows: [],
    fields: [],
    opinionsByStage: {},
    packages: 0,
    nonHits: 0,
    feedbackTotal: 0,
    falsePositives: 0,
    candidates: 0,
    orgScopes: 0,
    auditToday: 0,
    deniedToday: 0,
    finalLocks: 0,
    ...patch,
  };
}

describe("six live domains", () => {
  it("returns zeros and empty copy inputs when no rows exist", () => {
    const domains = buildSixDomains(facts());
    expect(domains.inflight.count).toBe(0);
    expect(domains.inflight.amount).toBe(0);
    expect(domains.inflight.overdueCount).toBe(0);
    expect(domains.inflight.overdueAmount).toBe(0);
    expect(domains.inflight.spark7).toHaveLength(7);
    expect(domains.inflight.spark30).toHaveLength(30);
    expect(domains.inflight.spark7.every((point) => point.count === 0)).toBe(true);
    expect(domains.inflight.tiers.reduce((sum, tier) => sum + tier.count, 0)).toBe(0);
    expect(domains.pipeline.stages).toHaveLength(5);
    expect(domains.pipeline.stages.map((stage) => stage.name)).toEqual(["起草", "审查", "审批决策", "签署与履约", "已结案"]);
    expect(domains.rules.falsePositiveRate).toBeNull();
    expect(domains.fields.slots).toBe(18);
    expect(domains.fields.highShare).toBeNull();
    expect(domains.closure.auditToday).toBe(0);
    expect(domains.org.departments).toEqual([]);
  });

  it("sums in-flight amount, tiers, overdue and keeps closed contracts out of the live total", () => {
    const domains = buildSixDomains(facts({
      rows: [
        row({ contractId: "live", amount: 200000, amountTier: "MID_100K_500K", state: "overdue", pending: true, highOpen: 2, midOpen: 1 }),
        row({ contractId: "draft", amount: 50000, amountTier: "LT_100K", stage: "draft", departmentId: "d2", departmentName: "法务部", assigneeId: "u2", assigneeName: "乙" }),
        row({ contractId: "done", amount: 900000, amountTier: "GE_500K", stage: "closed", state: "normal" }),
      ],
      opinionsByStage: { review: 3 },
      fields: [{ confidence: 0.9 }, { confidence: 0.7 }, { confidence: 0.4 }],
      feedbackTotal: 4,
      falsePositives: 1,
      candidates: 2,
      packages: 1,
      nonHits: 5,
      orgScopes: 3,
      auditToday: 6,
      deniedToday: 1,
      finalLocks: 1,
    }));
    expect(domains.inflight.count).toBe(2);
    expect(domains.inflight.amount).toBe(250000);
    expect(domains.inflight.overdueCount).toBe(1);
    expect(domains.inflight.overdueAmount).toBe(200000);
    expect(domains.inflight.tiers.find((tier) => tier.key === "MID_100K_500K")).toMatchObject({ count: 1, amount: 200000 });
    expect(domains.inflight.tiers.reduce((sum, tier) => sum + tier.count, 0)).toBe(2);
    expect(domains.inflight.spark7.at(-1)?.count).toBe(2);
    expect(domains.pipeline.stages.find((stage) => stage.key === "review")).toMatchObject({ count: 1, backlog: 1, overdue: 1, opinions: 3 });
    expect(domains.pipeline.stages.filter((stage) => stage.key !== "closed").reduce((sum, stage) => sum + stage.count, 0)).toBe(2);
    expect(domains.pipeline.stages.find((stage) => stage.key === "closed")?.count).toBe(1);
    expect(domains.org.departments).toHaveLength(2);
    expect(domains.org.departments[0]).toMatchObject({ overdue: 1, normal: 0, warn: 0 });
    expect(domains.rules).toMatchObject({ high: 2, mid: 1, falsePositiveRate: 25, candidates: 2, fastApprove: 0 });
    expect(domains.fields.bands).toEqual({ high: 1, mid: 1, low: 1 });
    expect(domains.fields.highShare).toBe(33.3);
    expect(domains.closure).toMatchObject({ auditToday: 6, deniedToday: 1, finalLocks: 1, pendingSeal: 0 });
  });

  it("counts seal, archive, finance, formality and missing fields only from row flags", () => {
    const domains = buildSixDomains(facts({
      rows: [
        row({ pendingSeal: true, stage: "sign", formalityFast: true, formalityLowRead: true, missingRequired: true, minConfidence: 0.4, financeAbnormal: true, archiveLate: true, partyAlert: true }),
      ],
    }));
    expect(domains.closure).toMatchObject({ pendingSeal: 1, archiveOverdue: 1, financeAbnormal: 1, partyAlerts: 1 });
    expect(domains.rules.fastApprove).toBe(1);
    expect(domains.rules.lowRead).toBe(1);
    expect(domains.fields.missingRequired).toBe(1);
    expect(domains.fields.lowContracts).toBe(1);
    expect(isFalsePositiveFeedback({ type: "FALSE_POSITIVE", fpReason: "" })).toBe(true);
    expect(isFalsePositiveFeedback({ type: "ADOPT", fpReason: "  " })).toBe(false);
    expect(requiredFieldGap([], "销售", "产品与服务销售合同")).toBe(false);
    expect(requiredFieldGap([{ key: "contractName", value: "合同" }, { key: "penaltyRatio", value: "" }], "销售", "产品与服务销售合同")).toBe(true);
  });
});
