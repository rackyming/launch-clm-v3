import { RULES } from "./catalog";

export interface ScreenContext {
  text: string;
  ourName: string;
  counterpartyName: string;
  categoryL1: string;
  categoryL2: string;
  pricingMode: string;
  approvalAmount: number | null;
  taxHardware?: number | null;
  taxService?: number | null;
  prepayRatio?: number | null;
  paymentDays?: number | null;
  warrantyMonths?: number | null;
  retentionRatio?: number | null;
  amountConsistent?: boolean;
  qccHighRisk?: boolean;
  qccUnavailable?: boolean;
  erpUnavailable?: boolean;
  ocrFailed?: boolean;
  contactComplete?: boolean;
}

export interface Finding {
  ruleCode: string;
  level: "BLOCK" | "HIGH" | "MID" | "LOW";
  title: string;
  detail: string;
  aiIncomplete: boolean;
  clauseHint: string;
}

export interface LlmReview {
  findings: { ruleCode: string; detail: string; level?: Finding["level"] }[];
  degraded: boolean;
  reason?: string;
}

const EXACT = new Set(["RULE-01", "RULE-02", "RULE-04", "RULE-06", "RULE-08", "RULE-10", "RULE-11", "RULE-25", "RULE-26"]);

export function screenContract(ctx: ScreenContext, llm?: LlmReview): { findings: Finding[]; degradedRules: string[] } {
  const findings: Finding[] = [];
  const degradedRules: string[] = [];
  const text = ctx.text || "";

  const push = (ruleCode: string, level: Finding["level"], detail: string, clauseHint = "", aiIncomplete = false) => {
    const meta = RULES.find((r) => r.code === ruleCode);
    findings.push({
      ruleCode,
      level,
      title: meta ? `${ruleCode} ${meta.question}` : ruleCode,
      detail,
      aiIncomplete,
      clauseHint,
    });
  };

  if (!text.includes(ctx.ourName) || (ctx.counterpartyName && !text.includes(ctx.counterpartyName))) {
    push("RULE-01", "BLOCK", "正文未能同时核对到我方主体与相对方名称，主体一致性未通过。", "首部");
  }
  if (ctx.amountConsistent === false) {
    push("RULE-02", "BLOCK", "金额大写、小写或明细合计不一致。", "金额条款");
  }
  const required = ["质保", "验收", "发票", "违约", "付款"];
  const missing = required.filter((w) => !text.includes(w));
  if (missing.length) push("RULE-03", "MID", `全文未见：${missing.join("、")}`, "必备条款");

  if (ctx.taxHardware != null && Math.abs(ctx.taxHardware - 0.13) > 0.001) {
    push("RULE-04", "BLOCK", `硬件税率 ${pct(ctx.taxHardware)}，制度要求 13%。`, "税率");
  }
  if (ctx.taxService != null && Math.abs(ctx.taxService - 0.06) > 0.001 && /软件|服务|升级/.test(text)) {
    push("RULE-04", "BLOCK", `软件、升级或服务费税率 ${pct(ctx.taxService)}，制度要求 6%。`, "税率");
  }
  if (/硬件/.test(text) && /软件|升级服务/.test(text) && !/分别|其中硬件|软件升级服务适用/.test(text)) {
    push("RULE-05", "MID", "软硬件混合计价，未见分别标价。", "金额条款");
  }
  if ((ctx.paymentDays ?? 0) > 90 || /([9][1-9]|[1-9]\d{2,})\s*日/.test(text) && /付款|账期/.test(text)) {
    if ((ctx.paymentDays ?? 0) > 90) push("RULE-06", "MID", `结算周期 ${ctx.paymentDays} 天，超过 90 天。`, "结算");
  }
  if (/商业承兑|财务公司/.test(text)) push("RULE-07", "MID", "结算方式含财务公司或商业承兑汇票。", "结算");
  const dev = /软件开发|定制开发/.test(text) || ctx.categoryL2.includes("开发");
  if (dev && ctx.prepayRatio != null && ctx.prepayRatio < 0.3) {
    push("RULE-08", "HIGH", `软件开发预付款比例 ${pct(ctx.prepayRatio)}，低于 30%。`, "付款");
  }
  const sellerDelay = /迟延|逾期/.test(text) && /违约金/.test(text) && /乙方|卖方/.test(text);
  const buyerPenalty = /甲方逾期付款|买方逾期付款|逾期付款违约金/.test(text);
  if (!buyerPenalty && /付款/.test(text)) {
    push("RULE-09", "MID", "未约定买方逾期付款违约金率。", "违约责任");
  }
  if ((ctx.retentionRatio ?? 0) > 0.1) push("RULE-10", "MID", `质保金比例 ${pct(ctx.retentionRatio ?? 0)}，超过 10%。`, "质保");
  if ((ctx.warrantyMonths ?? 0) > 12) push("RULE-11", "MID", `质保期 ${ctx.warrantyMonths} 个月，超过 1 年。`, "质保");
  if (/验收/.test(text) && !/日内|日期|期限|完成后\s*\d+/.test(text)) {
    push("RULE-12", "MID", "验收条款未列示具体时间或期限。", "验收");
  }
  if (/质保/.test(text) && !/验收合格之日/.test(text)) {
    push("RULE-13", "LOW", "质保起算未明确“验收合格之日”。", "质保");
  }
  if (ctx.erpUnavailable) push("RULE-14", "MID", "ERP 价格数据不可用，需财务人工录入标准价与最低价。", "价格", true);
  if (/赠品|赠送/.test(text)) push("RULE-15", "LOW", "合同含赠品，建议分摊均价。", "价格");
  if (ctx.qccUnavailable) push("RULE-16", "MID", "企查查查询暂不可用，已加入补查队列（不阻断提交）。", "资信", true);
  else if (ctx.qccHighRisk) push("RULE-16", "HIGH", "企查查命中高风险事件。", "资信");
  if (ctx.erpUnavailable) push("RULE-17", "MID", "ERP 回款与信用额度不可用，需财务人工登记。", "信用", true);
  if (ctx.qccUnavailable || ctx.erpUnavailable) {
    push("RULE-18", "MID", "综合授信依赖项缺失，需人工核对。", "信用", true);
  }
  if (/知识产权|侵权/.test(text) && !/归属|不侵权/.test(text)) {
    push("RULE-19", "MID", "涉及知识产权但归属或不侵权承诺不完整。", "知识产权");
  }
  if (/银行承兑/.test(text) && !/电汇|转账|现金/.test(text)) {
    push("RULE-20", "MID", "结算方式仅见银行承兑汇票，未见备选。", "结算");
  }
  if (/付款/.test(text) && !/日内|工作日|月结|验收合格/.test(text)) {
    push("RULE-21", "MID", "未明确付款具体期限或节点。", "付款");
  }
  if (/验收合格/.test(text) && !/最迟|不晚于|日内完成验收/.test(text)) {
    push("RULE-22", "LOW", "约定验收合格，但未约定最迟验收时间。", "验收");
  }
  if (sellerDelay && !buyerPenalty && ctx.categoryL1 === "销售") {
    push("RULE-23", "HIGH", "只约定我方迟延交付违约金，未约定对方逾期付款违约金，权利义务不对等。", "违约责任");
  }
  if (/未收到预付款.*发货|先发货/.test(text)) push("RULE-24", "MID", "未见预付款控制，存在未收款即发货。", "履约");
  if (ctx.contactComplete === false) push("RULE-25", "MID", "合同成立要件不完整（联系人、电话、地址或签约日期）。", "首部");
  if (ctx.categoryL1 === "采购" && ctx.prepayRatio != null && ctx.prepayRatio > 0.3) {
    push("RULE-26", "MID", `采购预付款比例 ${pct(ctx.prepayRatio)}，偏高。`, "付款");
  }
  if (/未验收.*付款|验收前付款/.test(text)) push("RULE-27", "MID", "未验收即付款。", "付款");
  if (/物流|运输|承运/.test(text) && !/毁损|风险承担|风险自/.test(text)) {
    push("RULE-28", "MID", "物流条款未约定货物毁损风险承担。", "物流");
  }
  if (/物流|运输|承运/.test(text) && !/赔偿标准|赔偿限额/.test(text)) {
    push("RULE-29", "MID", "物流条款未明确赔偿标准。", "物流");
  }
  if (/物流|运输|承运/.test(text) && !/运输险|责任险|保险/.test(text)) {
    push("RULE-30", "MID", "未约定货物运输责任险。", "物流");
  }
  if (ctx.ocrFailed) push("RULE-31", "MID", "OCR 未能确认有权签字人签字及签署日期，转人工逐页核对。", "签署页", true);

  if (llm?.degraded) {
    for (const rule of RULES) {
      if (EXACT.has(rule.code) || rule.exec === "EXACT") continue;
      if (findings.some((f) => f.ruleCode === rule.code)) continue;
      if (rule.exec === "EXTERNAL" || rule.exec === "LLM+OCR") continue;
      degradedRules.push(rule.code);
    }
    if (degradedRules.length) {
      push("RULE-03", "MID", `大模型审查超时或失败（${llm.reason || "降级"}）。以下规则标记 AI 未完成，不得视为未命中：${degradedRules.slice(0, 8).join("、")}`, "AI", true);
    }
  } else if (llm) {
    for (const extra of llm.findings) {
      if (findings.some((f) => f.ruleCode === extra.ruleCode)) continue;
      push(extra.ruleCode, extra.level ?? "MID", extra.detail, "AI");
    }
  }

  return { findings: dedupe(findings), degradedRules };
}

function dedupe(findings: Finding[]) {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = `${f.ruleCode}:${f.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pct(n: number) {
  return `${Math.round(n * 1000) / 10}%`;
}

export function appliesAtNode(ruleCode: string, node: string) {
  const rule = RULES.find((r) => r.code === ruleCode);
  return rule ? rule.node === node || rule.node.startsWith(node) : false;
}
