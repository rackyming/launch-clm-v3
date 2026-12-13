import { INITIATE_FIELDS, missingInitiateFields } from "./initiate-fields";
import { isOverdue, PIPELINE, round1, type SlaState } from "./flow-sla";

export const DOMAIN_KEYS = ["inflight", "pipeline", "org", "rules", "fields", "closure"] as const;
export type DomainKey = (typeof DOMAIN_KEYS)[number];

export const DOMAIN_LABEL: Record<DomainKey, string> = {
  inflight: "在途合同与金额",
  pipeline: "五段流水线与审批积压",
  org: "组织 / 中心 / 部门 / 处理人",
  rules: "AI 规则命中与误报率",
  fields: "18 字段 AI 抽取置信度",
  closure: "签署归档履约与风控审计",
};

export const TIER_ORDER = [
  { key: "LT_100K", label: "<10 万" },
  { key: "MID_100K_500K", label: "10–50 万" },
  { key: "GE_500K", label: "50 万+" },
  { key: "FRAMEWORK_ORDER", label: "框架" },
  { key: "UNSET", label: "未分档" },
] as const;

const DAY = 86400000;
const OPEN_DONE = new Set(["RESOLVED", "ACCEPTED", "FALSE_POSITIVE"]);
const FINANCE_BAD = new Set(["EXCEPTION", "FAILED", "ABNORMAL", "OVERDUE", "REJECTED", "MISMATCH"]);

export function shanghaiDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function shanghaiStart(now: Date) {
  return new Date(`${shanghaiDay(now)}T00:00:00+08:00`);
}

export type SparkPoint = { day: string; count: number };

export function sparkSeries(dates: string[], days: number, now: Date): SparkPoint[] {
  const buckets: SparkPoint[] = Array.from({ length: days }, (_, index) => {
    const date = new Date(now.getTime() - (days - 1 - index) * DAY);
    return { day: shanghaiDay(date), count: 0 };
  });
  const index = new Map(buckets.map((bucket, at) => [bucket.day, at]));
  for (const value of dates) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) continue;
    const at = index.get(shanghaiDay(parsed));
    if (at != null) buckets[at].count += 1;
  }
  return buckets;
}

export type DomainRow = {
  contractId: string;
  amount: number;
  amountTier: string | null;
  stage: string;
  state: SlaState;
  dwellDays: number;
  createdAt: string;
  pending: boolean;
  highOpen: number;
  midOpen: number;
  lowOpen: number;
  departmentId: string;
  departmentName: string;
  assigneeId: string;
  assigneeName: string;
  centerId: string;
  centerName: string;
  archiveLate: boolean;
  partyAlert: boolean;
  missingRequired: boolean;
  falsePositive: boolean;
  formalityFast: boolean;
  formalityLowRead: boolean;
  pendingSeal: boolean;
  financeAbnormal: boolean;
  minConfidence: number | null;
};

export type DomainFacts = {
  now: Date;
  rows: DomainRow[];
  fields: { confidence: number }[];
  opinionsByStage: Record<string, number>;
  packages: number;
  nonHits: number;
  feedbackTotal: number;
  falsePositives: number;
  candidates: number;
  orgScopes: number;
  auditToday: number;
  deniedToday: number;
  finalLocks: number;
};

export function requiredFieldGap(fields: { key: string; value: string }[], categoryL1 = "", categoryL2 = "") {
  if (!fields.length) return false;
  return missingInitiateFields(fields, categoryL2 || categoryL1, categoryL1).length > 0;
}

export function isFalsePositiveFeedback(item: { type: string; fpReason?: string | null }) {
  return item.type === "FALSE_POSITIVE" || !!(item.fpReason && item.fpReason.trim());
}

export function isOpenRisk(status: string) {
  return !OPEN_DONE.has(status);
}

export function financeLooksAbnormal(status: string) {
  return FINANCE_BAD.has(status);
}

function liveRows(rows: DomainRow[]) {
  return rows.filter((row) => row.stage !== "closed" && row.stage !== "terminated");
}

function stack3(rows: DomainRow[]) {
  return {
    normal: rows.filter((row) => row.state === "normal").length,
    warn: rows.filter((row) => row.state === "warn").length,
    overdue: rows.filter((row) => isOverdue(row.state)).length,
  };
}

function rate(part: number, whole: number) {
  return whole ? round1((part / whole) * 100) : null;
}

export function buildSixDomains(facts: DomainFacts) {
  const live = liveRows(facts.rows);
  const overdue = live.filter((row) => isOverdue(row.state));
  const tiers = TIER_ORDER.map((tier) => {
    const list = live.filter((row) => (row.amountTier || "UNSET") === tier.key);
    return { key: tier.key, label: tier.label, count: list.length, amount: list.reduce((sum, row) => sum + row.amount, 0) };
  });
  const spark7 = sparkSeries(live.map((row) => row.createdAt), 7, facts.now);
  const spark30 = sparkSeries(live.map((row) => row.createdAt), 30, facts.now);
  const stages = PIPELINE.map((stage) => {
    const list = stage.key === "closed" ? facts.rows.filter((row) => row.stage === "closed") : live.filter((row) => row.stage === stage.key);
    const avg = list.length ? round1(list.reduce((sum, row) => sum + row.dwellDays, 0) / list.length) : 0;
    return {
      key: stage.key,
      name: stage.name,
      count: list.length,
      amount: list.reduce((sum, row) => sum + row.amount, 0),
      backlog: list.filter((row) => row.pending).length,
      overdue: list.filter((row) => isOverdue(row.state)).length,
      avgDwellDays: avg,
      opinions: facts.opinionsByStage[stage.key] || 0,
    };
  });
  const group = (key: "department" | "assignee") => {
    const map = new Map<string, { id: string; name: string; rows: DomainRow[] }>();
    for (const row of live) {
      const id = key === "department" ? row.departmentId : row.assigneeId;
      const name = key === "department" ? row.departmentName : row.assigneeName;
      const bucket = map.get(id) || { id, name, rows: [] };
      bucket.rows.push(row);
      map.set(id, bucket);
    }
    return [...map.values()]
      .map((bucket) => ({ id: bucket.id, name: bucket.name, total: bucket.rows.length, ...stack3(bucket.rows) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 7);
  };
  const centers = new Map<string, { id: string; name: string; count: number }>();
  for (const row of live) {
    const id = row.centerId || "none";
    const current = centers.get(id) || { id, name: row.centerName || "未归属中心", count: 0 };
    current.count += 1;
    centers.set(id, current);
  }
  const high = live.reduce((sum, row) => sum + row.highOpen, 0);
  const mid = live.reduce((sum, row) => sum + row.midOpen, 0);
  const low = live.reduce((sum, row) => sum + row.lowOpen, 0);
  const bands = { high: 0, mid: 0, low: 0 };
  for (const field of facts.fields) {
    if (!Number.isFinite(field.confidence)) continue;
    if (field.confidence >= 0.85) bands.high += 1;
    else if (field.confidence >= 0.6) bands.mid += 1;
    else bands.low += 1;
  }
  const fieldTotal = bands.high + bands.mid + bands.low;
  return {
    inflight: {
      count: live.length,
      amount: live.reduce((sum, row) => sum + row.amount, 0),
      spark7,
      spark30,
      tiers,
      overdueCount: overdue.length,
      overdueAmount: overdue.reduce((sum, row) => sum + row.amount, 0),
    },
    pipeline: {
      stages,
      opinions: stages.reduce((sum, stage) => sum + stage.opinions, 0),
    },
    org: {
      scopes: facts.orgScopes,
      centers: [...centers.values()].sort((a, b) => b.count - a.count),
      departments: group("department"),
      assignees: group("assignee"),
    },
    rules: {
      high,
      mid,
      low,
      hits: high + mid + low,
      falsePositives: facts.falsePositives,
      feedbackTotal: facts.feedbackTotal,
      falsePositiveRate: rate(facts.falsePositives, facts.feedbackTotal),
      candidates: facts.candidates,
      packages: facts.packages,
      nonHits: facts.nonHits,
      fastApprove: live.filter((row) => row.formalityFast).length,
      lowRead: live.filter((row) => row.formalityLowRead).length,
    },
    fields: {
      slots: INITIATE_FIELDS.length,
      bands,
      total: fieldTotal,
      highShare: rate(bands.high, fieldTotal),
      missingRequired: facts.rows.filter((row) => row.missingRequired).length,
      lowContracts: facts.rows.filter((row) => row.minConfidence != null && row.minConfidence < 0.6).length,
    },
    closure: {
      pendingSeal: live.filter((row) => row.pendingSeal).length,
      archiveOverdue: live.filter((row) => row.archiveLate).length,
      financeAbnormal: live.filter((row) => row.financeAbnormal).length,
      partyAlerts: facts.rows.filter((row) => row.partyAlert).length,
      auditToday: facts.auditToday,
      deniedToday: facts.deniedToday,
      finalLocks: facts.finalLocks,
    },
  };
}

export type SixDomains = ReturnType<typeof buildSixDomains>;
