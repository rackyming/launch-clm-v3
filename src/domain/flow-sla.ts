export const PIPELINE = [
  { key: "draft", name: "起草", statuses: ["DRAFT", "FIELD_CONFIRMING", "RETURNED"] },
  { key: "review", name: "审查", statuses: ["SCREENING", "COUNTERSIGNING", "BUSINESS_REVIEW"] },
  { key: "decide", name: "审批决策", statuses: ["DECIDING", "APPROVED"] },
  { key: "sign", name: "签署与履约", statuses: ["FINAL_LOCKED", "SEALING", "ARCHIVING", "PERFORMING"] },
  { key: "closed", name: "已结案", statuses: ["CLOSED"] },
] as const;

export type StageKey = (typeof PIPELINE)[number]["key"];
export type SlaState = "normal" | "warn" | "overdue" | "severe";

export const TERMINATED = new Set(["REJECTED", "WITHDRAWN", "VOIDED"]);

export const DEFAULT_STAGE_SLA: Record<StageKey, number> = {
  draft: 3,
  review: 5,
  decide: 5,
  sign: 7,
  closed: 0,
};

export function stageOf(status: string): StageKey | "terminated" | "other" {
  if (TERMINATED.has(status)) return "terminated";
  const found = PIPELINE.find((stage) => (stage.statuses as readonly string[]).includes(status));
  return found ? found.key : "other";
}

export function stageName(key: string) {
  return PIPELINE.find((stage) => stage.key === key)?.name || key;
}

export function dwellDays(from: Date, now = new Date()) {
  return Math.max(0, (now.getTime() - from.getTime()) / 86400000);
}

export function slaState(dwell: number, slaDays: number): SlaState {
  if (slaDays <= 0) return "normal";
  const ratio = dwell / slaDays;
  if (ratio > 2) return "severe";
  if (ratio > 1) return "overdue";
  if (ratio >= 0.8) return "warn";
  return "normal";
}

export function isOverdue(state: SlaState) {
  return state === "overdue" || state === "severe";
}

/** Confirmed data-domain buckets: <0.60 / 0.60–0.85 / ≥0.85. */
export function confidenceBand(value: number): "low" | "mid" | "high" {
  if (value >= 0.85) return "high";
  if (value >= 0.6) return "mid";
  return "low";
}

export function round1(value: number) {
  return Math.round(value * 10) / 10;
}
