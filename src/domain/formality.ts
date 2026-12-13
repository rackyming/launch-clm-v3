import { SIG_WEIGHTS } from "./catalog";

export interface FormalitySignals {
  sig01: number;
  sig02: number;
  sig03: number;
  sig04: number;
  sig05: number;
  sig06: number;
}

export function clamp01(n: number) {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/** Real-time formality index. SIG-06 defaults to weight 0 and only raises an alert count. */
export function formalityIndex(signals: FormalitySignals, weights: Record<string, number> = SIG_WEIGHTS) {
  const s = {
    sig01: clamp01(signals.sig01),
    sig02: clamp01(signals.sig02),
    sig03: clamp01(signals.sig03),
    sig04: clamp01(signals.sig04),
    sig05: clamp01(signals.sig05),
    sig06: clamp01(signals.sig06),
  };
  const score =
    s.sig01 * (weights["SIG-01"] ?? 0) +
    s.sig02 * (weights["SIG-02"] ?? 0) +
    s.sig03 * (weights["SIG-03"] ?? 0) +
    s.sig04 * (weights["SIG-04"] ?? 0) +
    s.sig05 * (weights["SIG-05"] ?? 0) +
    s.sig06 * (weights["SIG-06"] ?? 0);
  const alerts = s.sig06 > 0.6 ? 1 : 0;
  return { score: Math.round(score * 1000) / 1000, signals: s, alerts };
}

export function textSimilarity(a: string, b: string) {
  const left = new Set(tokenize(a));
  const right = new Set(tokenize(b));
  if (!left.size && !right.size) return 1;
  let inter = 0;
  left.forEach((t) => {
    if (right.has(t)) inter += 1;
  });
  return inter / (left.size + right.size - inter || 1);
}

function tokenize(text: string) {
  return text.replace(/\s+/g, "").split("").filter(Boolean);
}
