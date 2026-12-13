import { FIELD_DEFS, RULES } from "@/domain/catalog";
import type { Finding } from "@/domain/rules";

export type LlmLevel = Finding["level"];
const LEVELS: readonly LlmLevel[] = ["BLOCK", "HIGH", "MID", "LOW"];
const MAX_CONTRACT_CHARS = 30000;

export interface LlmConfig {
  provider: string;
  base: string;
  model: string;
  apiKey: string;
  openai: boolean;
}

/** Read LLM settings from the environment. Returns null when no BASE_URL is set (local mock). */
export function llmConfig(env: Record<string, string | undefined> = process.env): LlmConfig | null {
  const base = (env.LLM_BASE_URL || "").trim().replace(/\/+$/, "");
  const declared = (env.LLM_PROVIDER || "").trim().toLowerCase();
  if (!base) return null;
  const openai =
    ["deepseek", "openai", "openai-compatible"].includes(declared) ||
    (declared !== "custom" && (/deepseek\.com/i.test(base) || /\/v1$/i.test(base)));
  const provider = declared && declared !== "mock" ? declared : openai ? (/deepseek\.com/i.test(base) ? "deepseek" : "openai-compatible") : "http";
  return {
    provider,
    base,
    model: (env.LLM_MODEL || "deepseek-chat").trim(),
    apiKey: env.LLM_API_KEY || "",
    openai,
  };
}

export function llmTimeoutMs(env: Record<string, string | undefined> = process.env) {
  const n = Number(env.LLM_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 30000;
}

export function chatCompletionsUrl(base: string) {
  return base.replace(/\/+$/, "") + "/chat/completions";
}

export const EXTRACT_SYSTEM_PROMPT = [
  "你是深圳市元征科技股份有限公司的合同信息抽取助手。",
  "请从用户提供的合同正文中抽取下列 18 个字段，并只输出一个 JSON 对象，不要输出任何解释或 Markdown。",
  "输出格式：{\"fields\": {\"<key>\": {\"value\": \"字段值\", \"confidence\": 0到1之间的小数}}}。",
  "字段 key 与含义：",
  ...FIELD_DEFS.map((f) => "- " + f.key + "：" + f.label),
  "规则：1) 必须严格使用上述 key，每个 key 都要出现；2) 合同中没有的信息 value 置为空字符串且 confidence 不超过 0.3，严禁臆造；",
  "3) amount 只填阿拉伯数字（不含币种符号和千分位逗号）；currency 填 CNY/USD 等代码；4) 日期统一为 YYYY-MM-DD；5) 所有 value 均为字符串。",
].join("\n");

const LLM_RULES = RULES.filter((r) => r.exec !== "EXACT" && r.exec !== "EXTERNAL");
export const REVIEW_SYSTEM_PROMPT = [
  "你是深圳市元征科技股份有限公司的法务与合规风控审查专家。",
  "请审查用户提供的合同正文，对照下列规则，找出合同中真实存在的风险点，并只输出一个 JSON 对象，不要输出解释或 Markdown。",
  "输出格式：{\"findings\": [{\"ruleCode\": \"RULE-xx\", \"level\": \"HIGH|MID|LOW\", \"detail\": \"中文风险描述，引用合同原文依据并给出修改建议\"}]}。",
  "level 含义：HIGH 重大风险，MID 一般风险，LOW 提示。没有发现风险时输出 {\"findings\": []}。",
  "ruleCode 必须来自以下列表，无法对应时用 RULE-19（其他非财务风险）：",
  ...LLM_RULES.map((r) => "- " + r.code + "：" + r.question),
  "要求：只报告合同文本中有依据的问题，不要臆造；同一规则可多条，但不要重复。",
].join("\n");

export function clipContract(text: string) {
  return text.length > MAX_CONTRACT_CHARS ? text.slice(0, MAX_CONTRACT_CHARS) + "\n…（正文过长，已截断）" : text;
}

/** Parse model output as JSON, tolerating Markdown code fences and surrounding prose. */
export function parseJsonLoose(raw: unknown): unknown {
  if (typeof raw !== "string") throw new Error("empty");
  let s = raw.trim();
  const fence = s.match(/^[\s\S]*?```(?:json|JSON)?\s*([\s\S]*?)```[\s\S]*$/);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error("invalid JSON");
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function scalar(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function clampConfidence(v: unknown, hasValue: boolean) {
  const n = typeof v === "number" ? v : Number(v);
  if (Number.isFinite(n)) return Math.min(1, Math.max(0, n));
  return hasValue ? 0.8 : 0.3;
}

export interface FieldOut {
  key: string;
  label: string;
  seq: number;
  value: string;
  confidence: number;
}

/**
 * Align model output to FIELD_DEFS order. Accepts {fields:{key:value|{value,confidence}}},
 * {fields:[{key,value,confidence}]} or a bare mapping. Missing fields fall back to localFields.
 */
export function parseExtract(parsed: unknown, localFields: FieldOut[]): FieldOut[] {
  const root = isObj(parsed) ? parsed : {};
  const payload = root.fields ?? root;
  const byKey = new Map<string, { value: string; confidence: unknown }>();
  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (isObj(item) && typeof item.key === "string") byKey.set(item.key, { value: scalar(item.value), confidence: item.confidence });
    }
  } else if (isObj(payload)) {
    for (const [key, v] of Object.entries(payload)) {
      if (isObj(v)) byKey.set(key, { value: scalar(v.value), confidence: v.confidence });
      else byKey.set(key, { value: scalar(v), confidence: undefined });
    }
  }
  const out = FIELD_DEFS.map((def) => {
    const hit = byKey.get(def.key);
    const local = localFields.find((f) => f.key === def.key);
    if (hit && hit.value) return { ...def, value: hit.value, confidence: clampConfidence(hit.confidence, true) };
    if (local) return { ...local, seq: def.seq, label: def.label };
    return { ...def, value: "", confidence: 0.3 };
  });
  if (!out.some((f, i) => byKey.get(FIELD_DEFS[i].key)?.value)) throw new Error("no usable fields");
  return out;
}

/** Validate findings: known rule code, enum level, non-empty string detail. BLOCK from a model is capped at HIGH. */
export function parseReview(parsed: unknown): { ruleCode: string; detail: string; level: LlmLevel }[] {
  const root = isObj(parsed) ? parsed : Array.isArray(parsed) ? { findings: parsed } : null;
  if (!root || !Array.isArray(root.findings)) throw new Error("schema");
  const known = new Set(RULES.map((r) => r.code));
  const out: { ruleCode: string; detail: string; level: LlmLevel }[] = [];
  const seen = new Set<string>();
  for (const item of root.findings) {
    if (!isObj(item)) continue;
    const detail = scalar(item.detail ?? item.description ?? item.message);
    if (!detail) continue;
    let code = scalar(item.ruleCode ?? item.rule).toUpperCase();
    const m = code.match(/RULE-?(\d{1,2})/);
    code = m ? "RULE-" + m[1].padStart(2, "0") : "";
    if (!known.has(code)) code = "RULE-19";
    const rawLevel = scalar(item.level).toUpperCase() as LlmLevel;
    let level: LlmLevel = LEVELS.includes(rawLevel) ? rawLevel : "MID";
    if (level === "BLOCK") level = "HIGH";
    const key = code + ":" + detail;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ruleCode: code, detail: detail.slice(0, 1000), level });
  }
  return out;
}
