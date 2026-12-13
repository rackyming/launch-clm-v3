import type { ErrorCode } from "./errors";

export const DEFAULT_MIN_READ_MS = 15_000;
export const HEARTBEAT_CAP_MS = 6_000;

export function normalizeReason(reason: string | null | undefined) {
  return (reason ?? "").replace(/\s+/g, " ").trim();
}

export function checkReadGate(input: {
  elapsedMs: number;
  requiredMs?: number;
  contextExpanded: boolean;
}): { ok: true } | { ok: false; code: "ERR-GATE-001"; message: string } {
  const required = input.requiredMs ?? DEFAULT_MIN_READ_MS;
  if (!input.contextExpanded) {
    return { ok: false, code: "ERR-GATE-001", message: "背景摘要未展开，阅读计时未开始" };
  }
  if (input.elapsedMs < required) {
    const left = Math.ceil((required - input.elapsedMs) / 1000);
    return { ok: false, code: "ERR-GATE-001", message: `最短阅读时长未满足，还需 ${left} 秒` };
  }
  return { ok: true };
}

export interface HitDisposal {
  id: string;
  level: "BLOCK" | "HIGH" | "MID" | "LOW";
  action: string | null;
  reason: string | null;
}

export function checkDisposalGate(input: {
  hits: HitDisposal[];
  nonHits: { id: string; read: boolean }[];
  requiredNonHitReads?: number;
  batch: boolean;
}): { ok: true } | { ok: false; code: ErrorCode; gaps: string[] } {
  const gaps: string[] = [];
  if (input.batch) gaps.push("禁止批量处理，不得全选或一次性处置");
  const reasons = input.hits.map((h) => normalizeReason(h.reason));
  input.hits.forEach((hit, index) => {
    const reason = reasons[index];
    if (!hit.action) gaps.push(`${hit.id} 未逐项处置`);
    if (!reason) gaps.push(`${hit.id} 处置理由为空`);
    if (reason && reasons.filter((r) => r && r === reason).length > 1) {
      gaps.push(`${hit.id} 处置理由与其他项完全相同`);
    }
    if ((hit.level === "HIGH" || hit.level === "BLOCK") && hit.action === "ACCEPT" && !reason) {
      gaps.push(`${hit.id} 接受高风险未填理由`);
    }
    if ((hit.level === "HIGH" || hit.level === "BLOCK") && !hit.action) {
      gaps.push(`${hit.id} 高风险未表态`);
    }
  });
  const required = input.requiredNonHitReads ?? Math.min(2, input.nonHits.length);
  const readCount = input.nonHits.filter((n) => n.read).length;
  if (readCount < required) gaps.push(`未命中项已阅 ${readCount}/${required}`);
  if (!gaps.length) return { ok: true };
  const code = gaps.some((g) => g.includes("高风险")) ? "ERR-RISK-002" : "ERR-RISK-001";
  return { ok: false, code, gaps: unique(gaps) };
}

export function acceptRiskAllowed(roleCode: string, level: string, legalAuthorized: boolean) {
  if (level !== "HIGH" && level !== "BLOCK") return true;
  if (roleCode === "ROLE-06") return true;
  if (roleCode === "ROLE-04" && legalAuthorized) return true;
  return false;
}

function unique(list: string[]) {
  return [...new Set(list)];
}
