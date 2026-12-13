import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { llmExtract, llmReview } from "./index";
import { chatCompletionsUrl, llmConfig, parseExtract, parseJsonLoose, parseReview } from "./llm";
import { FIELD_DEFS } from "@/domain/catalog";

const CONTRACT = "设备采购合同\n甲方（买方）：比亚迪汽车工业有限公司\n乙方：深圳市元征科技股份有限公司\n合同金额 ¥500,000，质保12个月。";

function chatResponse(content: unknown, init: { status?: number } = {}) {
  return new Response(JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json" },
  });
}

const saved = { ...process.env };
beforeEach(() => {
  process.env.LLM_PROVIDER = "deepseek";
  process.env.LLM_BASE_URL = "https://api.deepseek.com/";
  process.env.LLM_MODEL = "deepseek-chat";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_TIMEOUT_MS = "30000";
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...saved };
});

describe("llm config", () => {
  it("normalizes URLs and detects OpenAI-compatible endpoints", () => {
    expect(chatCompletionsUrl("https://api.deepseek.com/")).toBe("https://api.deepseek.com/chat/completions");
    expect(chatCompletionsUrl("https://api.deepseek.com/v1")).toBe("https://api.deepseek.com/v1/chat/completions");
    expect(llmConfig({ LLM_BASE_URL: "https://api.deepseek.com" })?.openai).toBe(true);
    expect(llmConfig({ LLM_BASE_URL: "https://x.example.com/v1" })?.openai).toBe(true);
    expect(llmConfig({ LLM_BASE_URL: "https://api.deepseek.com", LLM_PROVIDER: "custom" })?.openai).toBe(false);
    expect(llmConfig({ LLM_BASE_URL: "" })).toBeNull();
  });
  it("parses code-fenced JSON", () => {
    expect(parseJsonLoose("```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
    expect(parseJsonLoose("结果如下 {\"a\":2} 完毕")).toEqual({ a: 2 });
  });
});

describe("llmExtract (DeepSeek / OpenAI-compatible)", () => {
  it("calls /chat/completions in JSON mode and aligns the 18 fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      chatResponse({ fields: { contractName: { value: "设备采购合同", confidence: 0.95 }, amount: "500000", currency: { value: "CNY" } } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await llmExtract(CONTRACT);
    expect(out.provider).toBe("deepseek");
    expect(out.degraded).toBe(false);
    expect(out.fields.map((f) => f.key)).toEqual(FIELD_DEFS.map((f) => f.key));
    expect(out.fields.find((f) => f.key === "contractName")).toMatchObject({ value: "设备采购合同", confidence: 0.95 });
    expect(out.fields.find((f) => f.key === "amount")?.value).toBe("500000");
    // missing fields fall back to local extraction
    expect(out.fields.find((f) => f.key === "ourEntity")?.value).toContain("元征");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("deepseek-chat");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(init.headers.authorization).toBe("Bearer test-key");
  });

  it("accepts array form and markdown-fenced output", () => {
    const fenced = parseJsonLoose("```json\n" + JSON.stringify({ fields: [{ key: "uscc", value: "9144030071526726XG", confidence: 0.9 }] }) + "\n```");
    const local = FIELD_DEFS.map((d) => ({ ...d, value: "", confidence: 0.42 }));
    const fields = parseExtract(fenced, local);
    expect(fields).toHaveLength(18);
    expect(fields.find((f) => f.key === "uscc")?.value).toBe("9144030071526726XG");
  });

  it("degrades on timeout", async () => {
    process.env.LLM_TIMEOUT_MS = "20";
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, init: { signal: AbortSignal }) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))))),
    );
    const out = await llmExtract(CONTRACT);
    expect(out.degraded).toBe(true);
    expect(out.reason).toBe("timeout");
    expect(out.fields).toHaveLength(18);
  });

  it("degrades on HTTP errors and unparsable output", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(chatResponse("x", { status: 401 })));
    expect((await llmExtract(CONTRACT)).reason).toBe("HTTP 401");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(chatResponse("not json at all")));
    expect((await llmExtract(CONTRACT)).degraded).toBe(true);
  });

  it("keeps the legacy /extract protocol for LLM_PROVIDER=custom", async () => {
    process.env.LLM_PROVIDER = "custom";
    process.env.LLM_BASE_URL = "https://llm.internal.example/api";
    const fields = FIELD_DEFS.map((d) => ({ ...d, value: "v", confidence: 0.9 }));
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ fields }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const out = await llmExtract(CONTRACT);
    expect(fetchMock.mock.calls[0][0]).toBe("https://llm.internal.example/api/extract");
    expect(out).toMatchObject({ provider: "http", degraded: false });
  });
});

describe("llmReview (DeepSeek / OpenAI-compatible)", () => {
  it("validates findings, normalizes rule codes and caps BLOCK at HIGH", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        chatResponse({
          findings: [
            { ruleCode: "RULE-9", level: "mid", detail: "未约定买方逾期付款违约金率" },
            { ruleCode: "RULE-99", level: "BLOCK", detail: "未知规则编号" },
            { ruleCode: "RULE-12", level: "weird", detail: "未列示验收期限" },
            { ruleCode: "RULE-12", level: "MID", detail: "" },
            "garbage",
            null,
          ],
        }),
      ),
    );
    const out = await llmReview(CONTRACT);
    expect(out.provider).toBe("deepseek");
    expect(out.degraded).toBe(false);
    expect(out.findings).toEqual([
      { ruleCode: "RULE-09", level: "MID", detail: "未约定买方逾期付款违约金率" },
      { ruleCode: "RULE-19", level: "HIGH", detail: "未知规则编号" },
      { ruleCode: "RULE-12", level: "MID", detail: "未列示验收期限" },
    ]);
  });

  it("rejects a response without a findings array and degrades", async () => {
    expect(() => parseReview({ foo: 1 })).toThrow();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(chatResponse({ foo: 1 })));
    const out = await llmReview(CONTRACT);
    expect(out).toMatchObject({ degraded: true, findings: [], reason: "schema" });
  });

  it("degrades on timeout", async () => {
    process.env.LLM_TIMEOUT_MS = "20";
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, init: { signal: AbortSignal }) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))))),
    );
    const out = await llmReview(CONTRACT);
    expect(out).toMatchObject({ degraded: true, reason: "timeout", provider: "degraded" });
  });
});
