import { FIELD_DEFS, OUR_COMPANY } from "@/domain/catalog";
import type { LlmReview } from "@/domain/rules";
import { EXTRACT_SYSTEM_PROMPT, REVIEW_SYSTEM_PROMPT, chatCompletionsUrl, clipContract, llmConfig, llmTimeoutMs, parseExtract, parseJsonLoose, parseReview, type LlmConfig } from "./llm";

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

const timeout = () => llmTimeoutMs();

async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await work(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function chatJson(cfg: LlmConfig, system: string, user: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(chatCompletionsUrl(cfg.base), {
    method: "POST",
    headers: { "content-type": "application/json", ...(cfg.apiKey ? { authorization: "Bearer " + cfg.apiKey } : {}) },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 4000,
      stream: false,
    }),
    signal,
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  return parseJsonLoose(json.choices?.[0]?.message?.content);
}

function errorReason(error: unknown) {
  if (error instanceof Error) return error.name === "AbortError" ? "timeout" : error.message;
  return "timeout";
}

export async function llmExtract(text: string): Promise<{ fields: ExtractedField[]; degraded: boolean; reason?: string; provider: string }> {
  const local = localExtract(text);
  const cfg = llmConfig();
  if (!cfg) return { fields: local, degraded: false, provider: "mock" };
  try {
    if (cfg.openai) {
      const parsed = await withTimeout((signal) => chatJson(cfg, EXTRACT_SYSTEM_PROMPT, "合同正文如下：\n" + clipContract(text), signal), llmTimeoutMs());
      return { fields: parseExtract(parsed, local), degraded: false, provider: cfg.provider };
    }
    const res = await withTimeout(
      (signal) =>
        fetch(cfg.base + "/extract", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(cfg.apiKey ? { authorization: "Bearer " + cfg.apiKey } : {}),
          },
          body: JSON.stringify({ text }),
          signal,
        }),
      llmTimeoutMs(),
    );
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = (await res.json()) as { fields?: ExtractedField[] };
    if (!json.fields?.length) throw new Error("empty");
    return { fields: json.fields, degraded: false, provider: "http" };
  } catch (error) {
    return { fields: local, degraded: true, reason: errorReason(error), provider: "mock-degraded" };
  }
}

export async function llmReview(text: string): Promise<LlmReview & { provider: string }> {
  const cfg = llmConfig();
  if (!cfg) return { findings: [], degraded: false, provider: "mock" };
  try {
    if (cfg.openai) {
      const parsed = await withTimeout((signal) => chatJson(cfg, REVIEW_SYSTEM_PROMPT, "合同正文如下：\n" + clipContract(text), signal), llmTimeoutMs());
      return { findings: parseReview(parsed), degraded: false, provider: cfg.provider };
    }
    const res = await withTimeout(
      (signal) =>
        fetch(cfg.base + "/review", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(cfg.apiKey ? { authorization: "Bearer " + cfg.apiKey } : {}),
          },
          body: JSON.stringify({ text, schema: "risk_finding.v1" }),
          signal,
        }),
      llmTimeoutMs(),
    );
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = (await res.json()) as LlmReview;
    if (!json || !Array.isArray(json.findings)) throw new Error("schema");
    return { ...json, degraded: false, provider: "http" };
  } catch (error) {
    return { findings: [], degraded: true, reason: errorReason(error), provider: "degraded" };
  }
}

function localExtract(text: string): ExtractedField[] {
  const amount = text.match(/¥?\s?([0-9][0-9,]{2,})/)?.[1]?.replace(/,/g, "") ?? "";
  const values: Record<string, string> = {
    contractName: text.split("\n")[0]?.slice(0, 80) || "未命名合同",
    categoryL1: /采购/.test(text) ? "采购" : /租赁/.test(text) ? "租赁" : /战略/.test(text) ? "战略合作" : /投资|借款|担保/.test(text) ? "投融资" : "销售",
    categoryL2: /框架/.test(text) ? "产品与服务销售合同" : /维保|补充/.test(text) ? "合同补充协议" : "产品与服务销售合同",
    ourEntity: OUR_COMPANY,
    counterparty: text.match(/甲方（买方）[：:]([^\n，。]+)/)?.[1]?.trim() || text.match(/相对方[：:]([^\n]+)/)?.[1]?.trim() || "",
    uscc: text.match(/[0-9A-Z]{18}/)?.[0] || "",
    pricingMode: /预估上限|框架/.test(text) ? "框架" : /分成/.test(text) ? "分成" : "固定金额",
    amount: amount,
    currency: /美元|USD/.test(text) ? "USD" : "CNY",
    tax: /13%/.test(text) ? "硬件 13%；软件/服务 6%" : "",
    prepay: /不设预付款|无预付款/.test(text) ? "无预付款" : "见付款条款",
    payPlan: text.match(/付款[^。\n]{0,40}/)?.[0] || "",
    deliveryPlan: text.match(/交付[^。\n]{0,40}/)?.[0] || "",
    signDate: "",
    effective: /签章之日起生效/.test(text) ? "双方签章之日起生效" : "",
    expiry: text.match(/20\d{2}[-年]\d{1,2}[-月]\d{1,2}日?/)?.[0] || "",
    warranty: text.match(/质保[^。\n]{0,30}/)?.[0] || "",
    dispute: text.match(/争议[^。\n]{0,40}/)?.[0] || "",
  };
  return FIELD_DEFS.map((field) => ({
    ...field,
    value: values[field.key] || "",
    confidence: values[field.key] ? 0.86 : 0.42,
  }));
}

export async function qccLookup(input: { name: string; uscc: string }): Promise<QccProfile> {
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
