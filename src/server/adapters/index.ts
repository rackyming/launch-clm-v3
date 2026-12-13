import { OUR_COMPANY } from "@/domain/catalog";
import { recordIntegration } from "../integration-log";
import { INITIATE_FIELDS } from "@/domain/initiate-fields";
import type { LlmReview } from "@/domain/rules";

export interface ExtractedField {
  key: string;
  label: string;
  seq: number;
  value: string;
  confidence: number;
}

export interface QccProfile {
  status: string;
  dishonest: number;
  abnormal: number;
  lawsuits: number;
  penalty: number;
  highRisk: boolean;
  summary: string;
  source: "MOCK" | "HTTP";
  degraded: boolean;
}

const timeout = () => Number(process.env.LLM_TIMEOUT_MS || 8000);

async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await work(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function llmExtract(text: string): Promise<{ fields: ExtractedField[]; degraded: boolean; reason?: string; provider: string }> {
  const local = localExtract(text);
  const base = process.env.LLM_BASE_URL;
  if (!base) return { fields: local, degraded: false, provider: "mock" };
  try {
    const res = await withTimeout(
      (signal) =>
        fetch(`${base.replace(/\/$/, "")}/extract`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(process.env.LLM_API_KEY ? { authorization: `Bearer ${process.env.LLM_API_KEY}` } : {}),
          },
          body: JSON.stringify({ text }),
          signal,
        }),
      timeout(),
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { fields?: ExtractedField[] };
    if (!json.fields?.length) throw new Error("empty");
    return { fields: json.fields, degraded: false, provider: "http" };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "timeout";
    return { fields: local, degraded: true, reason, provider: "mock-degraded" };
  }
}

export async function llmReview(text: string): Promise<LlmReview & { provider: string }> {
  const base = process.env.LLM_BASE_URL;
  if (!base) return { findings: [], degraded: false, provider: "mock" };
  try {
    const res = await withTimeout(
      (signal) =>
        fetch(`${base.replace(/\/$/, "")}/review`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(process.env.LLM_API_KEY ? { authorization: `Bearer ${process.env.LLM_API_KEY}` } : {}),
          },
          body: JSON.stringify({ text, schema: "risk_finding.v1" }),
          signal,
        }),
      timeout(),
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as LlmReview;
    if (!json || !Array.isArray(json.findings)) throw new Error("schema");
    return { ...json, degraded: false, provider: "http" };
  } catch (error) {
    return {
      findings: [],
      degraded: true,
      reason: error instanceof Error ? error.message : "timeout",
      provider: "degraded",
    };
  }
}

function localExtract(text: string): ExtractedField[] {
  const amount = text.match(/¥?\s?([0-9][0-9,]{2,})/)?.[1]?.replace(/,/g, "") ?? "";
  const penalty = text.match(/违约金[^。\n]{0,12}?(\d+(?:\.\d+)?)\s*%/)?.[1] || "";
  const values: Record<string, string> = {
    contractName: text.split("\n")[0]?.slice(0, 80) || "",
    contractType: /框架/.test(text) ? "采购框架" : /维保|补充/.test(text) ? "补充协议" : /采购/.test(text) ? "采购" : "销售",
    ourEntity: OUR_COMPANY,
    counterparty: text.match(/甲方（买方）[：:]([^\n，。]+)/)?.[1]?.trim() || text.match(/相对方[：:]([^\n]+)/)?.[1]?.trim() || "",
    uscc: text.match(/[0-9A-Z]{18}/)?.[0] || "",
    amount,
    currencyTax: /美元|USD/.test(text) ? "USD" : /13%/.test(text) ? "CNY / 13%" : "CNY",
    payMethod: text.match(/付款[^。\n]{0,40}/)?.[0] || "",
    settleCycle: text.match(/(\d+\s*日)/)?.[1] || "",
    signDate: "",
    effectiveDate: /签章之日起生效/.test(text) ? "双方签章之日" : "",
    expiryDate: text.match(/20\d{2}[-年]\d{1,2}[-月]\d{1,2}日?/)?.[0] || "",
    warranty: text.match(/质保[^。\n]{0,30}/)?.[0] || "",
    penaltyRatio: penalty ? `${penalty}%` : "",
    dispute: text.match(/争议[^。\n]{0,40}/)?.[0] || "",
    deliveryPlace: text.match(/交付地点[：:]([^\n]+)/)?.[1]?.trim() || "",
    department: "",
    projectRef: text.match(/商机号\s*([A-Za-z0-9-]+)/)?.[1] || "",
  };
  return INITIATE_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    seq: field.seq,
    value: values[field.key] || "",
    confidence: values[field.key] ? (field.key === "penaltyRatio" ? 0.72 : 0.93) : 0.42,
  }));
}

export async function qccLookup(input: { name: string; uscc: string }): Promise<QccProfile> {
  const started = Date.now();
  const profile = await qccLookupInner(input);
  await recordIntegration({ provider: "qcc", operation: "lookup", ok: true, degraded: profile.degraded, latencyMs: Date.now() - started, detail: profile.source });
  return profile;
}

async function qccLookupInner(input: { name: string; uscc: string }): Promise<QccProfile> {
  const base = process.env.QICHACHA_BASE_URL;
  if (!base) {
    const risky = /异常|失信|空壳/.test(input.name);
    return {
      status: "存续",
      dishonest: risky ? 1 : 0,
      abnormal: risky ? 1 : 0,
      lawsuits: risky ? 2 : 0,
      penalty: 0,
      highRisk: risky,
      summary: risky ? "命中失信或经营异常，建议强制加签法务。" : "存续，近 90 天无行政处罚。",
      source: "MOCK",
      degraded: false,
    };
  }
  try {
    const res = await withTimeout(
      (signal) =>
        fetch(`${base.replace(/\/$/, "")}/enterprise`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(process.env.QICHACHA_API_KEY ? { authorization: `Bearer ${process.env.QICHACHA_API_KEY}` } : {}),
          },
          body: JSON.stringify(input),
          signal,
        }),
      timeout(),
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as QccProfile;
    return { ...json, source: "HTTP", degraded: false };
  } catch {
    return {
      status: "未知",
      dishonest: 0,
      abnormal: 0,
      lawsuits: 0,
      penalty: 0,
      highRisk: false,
      summary: "企查查不可用，已加入补查队列，不阻断起草与提交。",
      source: "MOCK",
      degraded: true,
    };
  }
}

export async function pushDingtalk(card: { id: string; title: string; userId: string; url: string }) {
  const hook = process.env.DINGTALK_WEBHOOK_URL;
  if (!hook) return { delivered: true, mode: "local" as const };
  try {
    const res = await withTimeout(
      (signal) =>
        fetch(hook, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ msgtype: "actionCard", actionCard: card }),
          signal,
        }),
      5000,
    );
    return { delivered: res.ok, mode: "webhook" as const };
  } catch {
    return { delivered: false, mode: "webhook" as const };
  }
}

export async function hrSync() {
  const started = Date.now();
  const result = await hrSyncInner();
  await recordIntegration({ provider: "hr", operation: "sync", ok: true, degraded: result.source.includes("degraded"), latencyMs: Date.now() - started, detail: result.note });
  return result;
}

async function hrSyncInner() {
  const url = process.env.HR_SYNC_URL;
  if (!url) {
    return { source: "local-snapshot", changed: 0, note: "未配置 HR_SYNC_URL，使用本系统组织快照。" };
  }
  try {
    const res = await withTimeout((signal) => fetch(url, { signal, headers: process.env.HR_SYNC_TOKEN ? { authorization: `Bearer ${process.env.HR_SYNC_TOKEN}` } : {} }), 8000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { changed?: number };
    return { source: "hr", changed: json.changed ?? 0, note: "HR 同步完成" };
  } catch (error) {
    return { source: "hr-degraded", changed: 0, note: error instanceof Error ? error.message : "HR 同步失败，保留本地快照" };
  }
}

export async function ocrPages(pages: { pageNo: number; expected: string; actual: string }[]) {
  const started = Date.now();
  const result = await ocrPagesInner(pages);
  await recordIntegration({ provider: "ocr", operation: "compare", ok: true, degraded: false, latencyMs: Date.now() - started, detail: result.provider });
  return result;
}

async function ocrPagesInner(pages: { pageNo: number; expected: string; actual: string }[]) {
  const base = process.env.OCR_BASE_URL;
  if (base) {
    try {
      const res = await withTimeout(
        (signal) =>
          fetch(`${base.replace(/\/$/, "")}/compare`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(process.env.OCR_API_KEY ? { authorization: `Bearer ${process.env.OCR_API_KEY}` } : {}),
            },
            body: JSON.stringify({ pages }),
            signal,
          }),
        timeout(),
      );
      if (res.ok) {
        const json = (await res.json()) as { pages: { pageNo: number; result: "MATCH" | "MANUAL" | "DIFF"; note: string }[] };
        return { provider: "http" as const, pages: json.pages };
      }
    } catch {
      /* fall through to local comparator */
    }
  }
  return {
    provider: "local" as const,
    pages: pages.map((page) => {
      const same = page.expected.replace(/\s/g, "") === page.actual.replace(/\s/g, "");
      if (same) return { pageNo: page.pageNo, result: "MATCH" as const, note: "页哈希与文字一致" };
      if (!page.actual.trim()) return { pageNo: page.pageNo, result: "MANUAL" as const, note: "OCR 空白，需人工复核" };
      return { pageNo: page.pageNo, result: "DIFF" as const, note: "与定稿页不一致" };
    }),
  };
}
