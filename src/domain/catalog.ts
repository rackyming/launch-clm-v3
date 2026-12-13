export const ROLES = [
  { code: "ROLE-01", name: "合同经办人", short: "经办人" },
  { code: "ROLE-02", name: "业务线负责人", short: "业务负责人" },
  { code: "ROLE-03", name: "专业会签人", short: "会签人" },
  { code: "ROLE-04", name: "法务审查人", short: "法务" },
  { code: "ROLE-05", name: "财务审查人", short: "财务" },
  { code: "ROLE-06", name: "审批决策人", short: "决策人" },
  { code: "ROLE-07", name: "签署人", short: "签署人" },
  { code: "ROLE-08", name: "行政印章管理员", short: "印章" },
  { code: "ROLE-09", name: "档案台账管理员", short: "档案" },
  { code: "ROLE-10", name: "审计监管人员", short: "审计" },
  { code: "ROLE-11", name: "业务配置管理员", short: "配置" },
  { code: "ROLE-12", name: "IT 运维与安全管理员", short: "IT 运维" },
] as const;

export type RoleCode = (typeof ROLES)[number]["code"];

export const CONTRACT_STATUSES = [
  "DRAFT",
  "FIELD_CONFIRMING",
  "SCREENING",
  "RETURNED",
  "COUNTERSIGNING",
  "BUSINESS_REVIEW",
  "DECIDING",
  "APPROVED",
  "FINAL_LOCKED",
  "SEALING",
  "ARCHIVING",
  "PERFORMING",
  "CLOSED",
  "REJECTED",
  "WITHDRAWN",
  "VOIDED",
] as const;

export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const STATUS_LABEL: Record<ContractStatus, string> = {
  DRAFT: "草稿",
  FIELD_CONFIRMING: "字段确认中",
  SCREENING: "AI 预审中",
  RETURNED: "已退回",
  COUNTERSIGNING: "会签中",
  BUSINESS_REVIEW: "业务线审阅",
  DECIDING: "决策中",
  APPROVED: "已通过",
  FINAL_LOCKED: "已定稿",
  SEALING: "用印中",
  ARCHIVING: "归档中",
  PERFORMING: "履约中",
  CLOSED: "已结清",
  REJECTED: "已否决",
  WITHDRAWN: "已撤回",
  VOIDED: "已作废",
};

export const NODES = [
  { code: "NODE-01", name: "发起与 AI 字段确认" },
  { code: "NODE-02", name: "AI 预审" },
  { code: "NODE-03", name: "专业会签" },
  { code: "NODE-04", name: "业务线审阅" },
  { code: "NODE-05", name: "管理小组决策" },
  { code: "NODE-06", name: "HIMT / 董事长" },
  { code: "NODE-07", name: "最终稿确认与定稿锁" },
  { code: "NODE-08", name: "用印" },
  { code: "NODE-09", name: "签署回传与逐页 OCR" },
  { code: "NODE-10", name: "归档台账与原件核销" },
  { code: "NODE-11", name: "履约" },
  { code: "NODE-12", name: "变更 / 补充 / 解除 / 续签" },
  { code: "NODE-13", name: "风险报告与纠纷" },
  { code: "NODE-14", name: "结清关闭" },
] as const;

export const TIER_LABEL = {
  LT_100K: "<10万",
  MID_100K_500K: "10-50万",
  GE_500K: "50万+",
} as const;

export type AmountTier = keyof typeof TIER_LABEL;

export const FIELD_DEFS = [
  { seq: 1, key: "contractName", label: "合同名称" },
  { seq: 2, key: "categoryL1", label: "一级分类" },
  { seq: 3, key: "categoryL2", label: "二级分类" },
  { seq: 4, key: "ourEntity", label: "我方签约主体" },
  { seq: 5, key: "counterparty", label: "相对方名称" },
  { seq: 6, key: "uscc", label: "统一社会信用代码" },
  { seq: 7, key: "pricingMode", label: "计价模式" },
  { seq: 8, key: "amount", label: "合同金额（含税）" },
  { seq: 9, key: "currency", label: "币种" },
  { seq: 10, key: "tax", label: "税率与税额" },
  { seq: 11, key: "prepay", label: "是否预付款及比例" },
  { seq: 12, key: "payPlan", label: "付款计划" },
  { seq: 13, key: "deliveryPlan", label: "交付计划" },
  { seq: 14, key: "signDate", label: "签订日期" },
  { seq: 15, key: "effective", label: "生效条件与日期" },
  { seq: 16, key: "expiry", label: "到期日期" },
  { seq: 17, key: "warranty", label: "质保期与质保金" },
  { seq: 18, key: "dispute", label: "争议解决方式与地点" },
] as const;

export const K1_WHITELIST = [
  "product",
  "quantity",
  "unitPrice",
  "amount",
  "term",
  "deliveryPlan",
  "contact",
] as const;

export const CATEGORIES: {
  l1: string;
  l2: string;
  line: "PROCUREMENT" | "SALES" | "TREASURY";
  countersign: string[];
}[] = [
  { l1: "采购", l2: "采购框架合同", line: "PROCUREMENT", countersign: ["部门经理", "财务代表", "采购副总监", "合同干系人", "法务"] },
  { l1: "采购", l2: "产品类采购合同", line: "PROCUREMENT", countersign: ["部门经理", "财务代表", "采购副总监", "知识产权专员", "合同干系人", "法务"] },
  { l1: "采购", l2: "服务类采购合同", line: "PROCUREMENT", countersign: ["部门经理", "财务代表", "知识产权专员", "合同干系人", "项目经理", "法务"] },
  { l1: "采购", l2: "研发技术类采购合同", line: "PROCUREMENT", countersign: ["部门经理", "财务代表", "知识产权专员", "合同干系人", "法务"] },
  { l1: "采购", l2: "工程采购", line: "PROCUREMENT", countersign: ["法律顾问", "财务代表", "合同干系人"] },
  { l1: "采购", l2: "物流仓储采购", line: "PROCUREMENT", countersign: ["法律顾问", "财务代表", "部门经理", "合同干系人"] },
  { l1: "销售", l2: "产品与服务销售合同", line: "SALES", countersign: ["部门经理", "财务代表", "合同干系人", "法务"] },
  { l1: "销售", l2: "产品与软件开发定制合同", line: "SALES", countersign: ["部门经理", "项目经理", "财务代表", "知识产权专员", "合同干系人", "法务"] },
  { l1: "销售", l2: "合同补充协议", line: "SALES", countersign: ["部门经理", "财务代表", "合同干系人", "法务"] },
  { l1: "销售", l2: "经销商协议", line: "SALES", countersign: ["部门经理", "财务代表", "合同干系人", "法务"] },
  { l1: "销售", l2: "委托代销协议", line: "SALES", countersign: ["部门经理", "财务代表", "合同干系人", "法务"] },
  { l1: "租赁", l2: "房屋/资产承租合同", line: "TREASURY", countersign: ["法律顾问", "财务代表", "部门经理", "合同干系人"] },
  { l1: "租赁", l2: "房屋/资产出租合同", line: "TREASURY", countersign: ["财务代表", "合同干系人", "法务"] },
  { l1: "投融资", l2: "担保/抵押合同", line: "TREASURY", countersign: ["部门经理", "合同干系人", "法务", "财务代表"] },
  { l1: "投融资", l2: "股权投资/借款合同", line: "TREASURY", countersign: ["部门经理", "合同干系人", "法务", "财务代表"] },
  { l1: "战略合作", l2: "战略合作协议", line: "TREASURY", countersign: ["财务代表", "合同干系人", "法务"] },
];

export const RULES: {
  code: string;
  dimension: string;
  question: string;
  action: "BLOCK" | "WARN";
  exec: "EXACT" | "LLM" | "EXACT+LLM" | "EXTERNAL" | "EXTERNAL+LLM" | "LLM+OCR";
  node: string;
  owner: string;
  partner: string;
  degrade: string;
}[] = [
  ["RULE-01", "主体与文本一致性", "卖方名称与我司一致；甲方名称前后统一", "BLOCK", "EXACT+LLM", "NODE-02", "ROLE-04", "ROLE-01", "LLM 部分失败标需人工核对"],
  ["RULE-02", "主体与文本一致性", "金额大写 = 小写；数量 × 单价 = 小计；小计和 = 总额", "BLOCK", "EXACT", "NODE-02", "ROLE-05", "ROLE-01", "不降级，失败进异常待办"],
  ["RULE-03", "主体与文本一致性", "全文缺失质保、验收、发票、违约、付款任一项", "WARN", "LLM", "NODE-02", "ROLE-04", "ROLE-05", "AI 未完成 + 补跑"],
  ["RULE-04", "税率发票", "硬件 13%；纯软件、升级、服务费 6%", "BLOCK", "EXACT", "NODE-02", "ROLE-05", "—", "不降级；仅适用境内法人"],
  ["RULE-05", "税率发票", "软硬件混合未拆开分别标价", "WARN", "LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-06", "结算与回款安全", "结算周期 > 90 天", "WARN", "EXACT+LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-07", "结算与回款安全", "结算方式含财务公司或商业承兑汇票", "WARN", "LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-08", "结算与回款安全", "软件开发合同预付款 < 30%", "WARN", "EXACT+LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-09", "结算与回款安全", "未约定买方逾期付款违约金率", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-05", "AI 未完成 + 补跑"],
  ["RULE-10", "结算与回款安全", "质保金比例 > 10%", "WARN", "EXACT+LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-11", "履约与质保", "质保期 > 1 年", "WARN", "EXACT+LLM", "NODE-03", "ROLE-03", "ROLE-04", "AI 未完成 + 补跑"],
  ["RULE-12", "履约与质保", "未列示具体验收时间或期限", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-13", "履约与质保", "未明确“验收合格之日”起算", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-14", "价格合理性", "对接 ERP 按物料成本判断标准价、最低价", "WARN", "EXTERNAL", "NODE-03", "ROLE-05", "—", "标外部数据不可用，财务人工录入"],
  ["RULE-15", "价格合理性", "合同或技术协议含赠品，建议分摊均价", "WARN", "LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-16", "客户信用与外部风险", "企查查工商与司法风险画像", "WARN", "EXTERNAL", "NODE-02", "ROLE-04", "ROLE-05", "加入补查队列，不阻断提交"],
  ["RULE-17", "历史回款与信用额度", "ERP 应收回款、守约情况、信用额度", "WARN", "EXTERNAL", "NODE-02", "ROLE-05", "—", "财务人工登记"],
  ["RULE-18", "综合授信结论", "外部风险等级 + 内部回款表现一句话结论", "WARN", "EXTERNAL+LLM", "NODE-03", "ROLE-05", "ROLE-04", "依赖项缺失时标需人工核对"],
  ["RULE-19", "其他非财务风险", "技术、知识产权侵权等", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-20", "销售-结算方式", "结算方式仅银行承兑汇票一种，无备选", "WARN", "LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-21", "销售-回款期限", "未明确付款具体期限或节点", "WARN", "LLM", "NODE-03", "ROLE-05", "ROLE-04", "AI 未完成 + 补跑"],
  ["RULE-22", "销售-验收", "验收日期不明确；验收合格但未约定最迟验收时间", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-23", "销售-违约责任", "权利义务不对等（只约延迟交付，未约延迟付款）", "WARN", "LLM", "NODE-03", "ROLE-04", "—", "AI 未完成 + 补跑"],
  ["RULE-24", "销售-履约执行", "未执行预付款，未收到预付款即发货", "WARN", "LLM", "NODE-11", "ROLE-05", "ROLE-01", "AI 未完成 + 补跑"],
  ["RULE-25", "销售-合同主体", "合同成立要件不完整（经办人、客户联系人、电话、地址、签约日期）", "WARN", "EXACT+LLM", "NODE-01", "ROLE-01", "ROLE-04", "AI 未完成 + 补跑"],
  ["RULE-26", "采购-结算方式", "预付款比例过高", "WARN", "EXACT+LLM", "NODE-03", "ROLE-05", "—", "AI 未完成 + 补跑"],
  ["RULE-27", "采购-履约执行", "未实现所有功能未验收即付款", "WARN", "LLM", "NODE-11", "ROLE-05", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-28", "采购-物流承运", "未约定货物毁损风险承担规则", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-29", "采购-物流承运", "未明确约定赔偿标准", "WARN", "LLM", "NODE-03", "ROLE-04", "ROLE-03", "AI 未完成 + 补跑"],
  ["RULE-30", "采购-物流承运", "未约定物流保险（货物运输责任险）", "WARN", "LLM", "NODE-03", "ROLE-03", "ROLE-04", "AI 未完成 + 补跑"],
  ["RULE-31", "合同执行", "是否有有权签字人签字及签署日期", "WARN", "LLM+OCR", "NODE-09", "ROLE-09", "ROLE-08", "OCR 失败转人工逐页核对"],
].map(([code, dimension, question, action, exec, node, owner, partner, degrade]) => ({
  code,
  dimension,
  question,
  action: action as "BLOCK" | "WARN",
  exec: exec as "EXACT" | "LLM" | "EXACT+LLM" | "EXTERNAL" | "EXTERNAL+LLM" | "LLM+OCR",
  node,
  owner,
  partner,
  degrade,
}));

export const SIG_WEIGHTS = {
  "SIG-01": 0.3,
  "SIG-02": 0.2,
  "SIG-03": 0.2,
  "SIG-04": 0.15,
  "SIG-05": 0.15,
  "SIG-06": 0,
} as const;

export const CLEAN_EXPORT_CHECKS = [
  { id: "accept_revisions", label: "接受全部已采纳修订" },
  { id: "strip_revisions", label: "删除修订痕迹" },
  { id: "strip_comments", label: "删除批注" },
  { id: "strip_risk_notes", label: "删除内部风险意见与隐藏风险批注" },
  { id: "strip_hidden", label: "删除隐藏文字" },
  { id: "strip_metadata", label: "清空文档元数据（作者、单位、修订人、模板路径、自定义属性）" },
  { id: "rename", label: "文件名按对外命名规则重命名" },
] as const;

export const OUR_COMPANY = "深圳市元征科技股份有限公司";

export function roleName(code: string) {
  return ROLES.find((r) => r.code === code)?.name ?? code;
}
