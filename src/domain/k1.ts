import { K1_WHITELIST } from "./catalog";
import { sameTier } from "./amount";
import { fail, type Result } from "./errors";

export interface K1Input {
  keyCustomer: boolean;
  whitelistActive: boolean;
  changedFields: string[];
  baselineAmount: number | null;
  nextAmount: number | null;
  highRiskCount: number;
  blockCount: number;
  qccHighRisk: boolean;
  exemptionEnabled: boolean;
  baselineIsAdaptationBase: boolean;
}

export interface K1Result {
  eligible: boolean;
  failed: string[];
  countersignMode: "FULL" | "SIMPLE";
  decisionKept: true;
  owner: "FINANCE" | "LEGAL" | null;
}

const AMOUNT_FIELDS = new Set(["amount", "quantity", "unitPrice", "deliveryPlan"]);

/** K1: all four conditions plus the exemption switch. Decision layer is never removed. */
export function evaluateK1(input: K1Input): K1Result {
  const failed: string[] = [];
  if (!input.baselineIsAdaptationBase) failed.push("C0 改编来源不是已确认的改编基准版");
  if (!input.keyCustomer || !input.whitelistActive) failed.push("C1 不在有效重点客户白名单");
  const outside = input.changedFields.filter((f) => !K1_WHITELIST.includes(f as (typeof K1_WHITELIST)[number]));
  if (outside.length) failed.push(`C2 白名单外字段：${outside.join("、")}`);
  if (input.baselineAmount == null || input.nextAmount == null || !sameTier(input.baselineAmount, input.nextAmount)) {
    failed.push("C3 金额跨档或缺少可比金额");
  }
  if (input.highRiskCount > 0 || input.blockCount > 0 || input.qccHighRisk) failed.push("C4 存在高风险、BLOCK 或企查查高风险");
  if (!input.exemptionEnabled) failed.push("豁免开关未开启，按完整流程执行");
  const amountTouch = input.changedFields.some((f) => AMOUNT_FIELDS.has(f));
  const eligible = failed.length === 0;
  return {
    eligible,
    failed,
    countersignMode: eligible ? "SIMPLE" : "FULL",
    decisionKept: true,
    owner: eligible ? (amountTouch ? "FINANCE" : "LEGAL") : null,
  };
}

export function assertK1(input: K1Input): Result<K1Result> {
  const result = evaluateK1(input);
  if (!result.eligible) return fail("ERR-SIMPLE-001", result.failed.join("；"));
  return { ok: true, data: result };
}
