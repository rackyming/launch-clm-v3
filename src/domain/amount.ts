import type { AmountTier } from "./catalog";
import { fail, type Result } from "./errors";

const DIGIT: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  壹: 1, 贰: 2, 叁: 3, 肆: 4, 伍: 5, 陆: 6, 柒: 7, 捌: 8, 玖: 9,
};

const SMALL: Record<string, number> = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };

export type PricingMode = "FIXED" | "CAP" | "FRAMEWORK" | "SHARE" | "NONE" | "MULTI";

/** K2: <10万 / 10万（含）–50万 / ≥50万. Never route an unfixed amount as zero. */
export function tierOf(amountCny: number): AmountTier {
  if (amountCny < 100_000) return "LT_100K";
  if (amountCny < 500_000) return "MID_100K_500K";
  return "GE_500K";
}

export function sameTier(a: number, b: number) {
  return tierOf(a) === tierOf(b);
}

export interface PricingInput {
  pricingMode: PricingMode;
  originalAmount?: number | null;
  estimatedCap?: number | null;
  currency?: string;
  fxRate?: number | null;
  noAmountReason?: string | null;
  financeConfirmedNoAmount?: boolean;
  parentApprovalAmount?: number | null;
  cumulativeDelta?: number | null;
  relationType?: string;
}

export function resolveApprovalAmount(input: PricingInput): Result<{ amount: number; tier: AmountTier; basis: string }> {
  const relation = input.relationType ?? "NEW";
  if (relation === "SUPPLEMENT" || relation === "AMENDMENT" || relation === "TERMINATION") {
    if (input.parentApprovalAmount == null || input.cumulativeDelta == null) {
      return fail("ERR-ROUTE-001", "关系型合同缺少原审批计价金额或累计净变更");
    }
    const amount = round2(input.parentApprovalAmount + input.cumulativeDelta);
    return { ok: true, data: { amount, tier: tierOf(amount), basis: "原金额 + 累计净变更（RT-11）" } };
  }

  const mode = input.pricingMode;
  const unfixed = mode === "FRAMEWORK" || mode === "SHARE" || mode === "NONE" || mode === "CAP";

  if (mode === "MULTI") {
    if (input.originalAmount == null || !input.fxRate) return fail("ERR-ROUTE-001", "外币缺少金额或已确认汇率");
    const amount = round2(input.originalAmount * input.fxRate);
    return { ok: true, data: { amount, tier: tierOf(amount), basis: "外币折本位币（RT-10）" } };
  }

  if (unfixed) {
    if (input.estimatedCap == null || input.estimatedCap <= 0) {
      if (mode === "NONE" && input.noAmountReason && input.financeConfirmedNoAmount) {
        return { ok: true, data: { amount: 0, tier: "LT_100K", basis: "不涉及金额，财务已确认" } };
      }
      return fail("ERR-ROUTE-002");
    }
    const amount = round2(input.estimatedCap);
    return { ok: true, data: { amount, tier: tierOf(amount), basis: "未定额按预估上限（RT-09）" } };
  }

  if (input.originalAmount == null) return fail("ERR-ROUTE-001", "固定金额合同缺少含税金额");
  const amount = round2(input.originalAmount);
  return { ok: true, data: { amount, tier: tierOf(amount), basis: "固定含税金额" } };
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Parse Chinese uppercase money such as 贰拾捌万陆仟元整 / 叁佰捌拾陆万元整. */
export function parseChineseAmount(raw: string): number | null {
  const text = raw.replace(/人民币|整|正/g, "").replace(/\s/g, "");
  if (!text) return null;
  const yuanIdx = text.search(/元|圆/);
  const intPart = yuanIdx >= 0 ? text.slice(0, yuanIdx) : text;
  const decPart = yuanIdx >= 0 ? text.slice(yuanIdx + 1) : "";
  const intValue = parseIntegerPart(intPart);
  if (intValue == null) return null;
  let jiao = 0;
  let fen = 0;
  if (decPart) {
    const j = decPart.match(/([零〇一二三四五六七八九壹贰叁肆伍陆柒捌玖])角/);
    const f = decPart.match(/([零〇一二三四五六七八九壹贰叁肆伍陆柒捌玖])分/);
    if (j) jiao = DIGIT[j[1]] ?? 0;
    if (f) fen = DIGIT[f[1]] ?? 0;
    if (!j && !f && decPart !== "") return null;
  }
  return round2(intValue + jiao / 10 + fen / 100);
}

function parseIntegerPart(part: string): number | null {
  if (!part) return 0;
  let total = 0;
  let rest = part;
  const yi = rest.indexOf("亿");
  if (yi >= 0) {
    const hi = parseWanGroup(rest.slice(0, yi));
    if (hi == null) return null;
    total += hi * 100_000_000;
    rest = rest.slice(yi + 1);
  }
  const wan = rest.indexOf("万");
  if (wan >= 0) {
    const hi = parseWanGroup(rest.slice(0, wan));
    if (hi == null) return null;
    total += hi * 10_000;
    rest = rest.slice(wan + 1);
  }
  if (rest) {
    const lo = parseWanGroup(rest);
    if (lo == null) return null;
    total += lo;
  }
  return total;
}

function parseWanGroup(part: string): number | null {
  if (!part) return 0;
  let total = 0;
  let current = 0;
  let seen = false;
  for (const ch of part) {
    if (ch in DIGIT) {
      current = DIGIT[ch];
      seen = true;
      continue;
    }
    if (ch in SMALL) {
      const unit = SMALL[ch];
      total += (current || 1) * unit;
      current = 0;
      seen = true;
      continue;
    }
    return null;
  }
  if (!seen && part.length) return null;
  return total + current;
}

export function checkAmountConsistency(input: {
  lower: number;
  upperText: string;
  lineAmounts: number[];
}): { consistent: boolean; linesSum: number; upperValue: number | null; gaps: string[] } {
  const upperValue = parseChineseAmount(input.upperText);
  const linesSum = round2(input.lineAmounts.reduce((s, n) => s + n, 0));
  const gaps: string[] = [];
  if (upperValue == null || Math.abs(upperValue - input.lower) > 0.001) gaps.push("大写与小写不一致");
  if (input.lineAmounts.length && Math.abs(linesSum - input.lower) > 0.001) gaps.push("明细合计与总额不一致");
  return { consistent: gaps.length === 0, linesSum, upperValue, gaps };
}
