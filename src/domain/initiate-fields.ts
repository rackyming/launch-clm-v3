export const INITIATE_FIELDS = [
  { seq: 1, key: "contractName", label: "合同名称", required: true },
  { seq: 2, key: "contractType", label: "合同类型", required: true },
  { seq: 3, key: "ourEntity", label: "我方主体", required: true },
  { seq: 4, key: "counterparty", label: "相对方", required: true },
  { seq: 5, key: "uscc", label: "统一信用代码", required: true },
  { seq: 6, key: "amount", label: "合同金额", required: true },
  { seq: 7, key: "currencyTax", label: "币种/税率", required: true },
  { seq: 8, key: "payMethod", label: "付款方式", required: true },
  { seq: 9, key: "settleCycle", label: "结算周期", required: true },
  { seq: 10, key: "signDate", label: "签订日期", required: true },
  { seq: 11, key: "effectiveDate", label: "生效日期", required: false },
  { seq: 12, key: "expiryDate", label: "到期日期", required: true },
  { seq: 13, key: "warranty", label: "质保期", required: true },
  { seq: 14, key: "penaltyRatio", label: "违约金比例", required: true },
  { seq: 15, key: "dispute", label: "争议解决", required: true },
  { seq: 16, key: "deliveryPlace", label: "交付地点", required: false, goods: true },
  { seq: 17, key: "department", label: "经办部门", required: true },
  { seq: 18, key: "projectRef", label: "关联项目", required: false },
] as const;

export type InitiateKey = (typeof INITIATE_FIELDS)[number]["key"];

export const TEMPLATES = [
  { id: "tpl-sale", name: "产品与服务销售合同", categoryL1: "销售", categoryL2: "产品与服务销售合同", locked: false },
  { id: "tpl-frame", name: "年度采购框架", categoryL1: "采购", categoryL2: "采购框架合同", locked: false },
  { id: "tpl-service", name: "服务类采购合同", categoryL1: "采购", categoryL2: "服务类采购合同", locked: false },
  { id: "tpl-maintain", name: "维保补充协议", categoryL1: "销售", categoryL2: "合同补充协议", locked: false },
  { id: "tpl-nda", name: "保密协议", categoryL1: "销售", categoryL2: "产品与服务销售合同", locked: false },
  { id: "tpl-dealer", name: "经销授权协议", categoryL1: "销售", categoryL2: "产品与服务销售合同", locked: false },
  { id: "tpl-saas", name: "SaaS 服务合同", categoryL1: "销售", categoryL2: "产品与服务销售合同", locked: false },
  { id: "tpl-oem", name: "OEM 采购框架", categoryL1: "采购", categoryL2: "采购框架合同", locked: true },
  { id: "tpl-lease", name: "场地租赁", categoryL1: "租赁", categoryL2: "房屋/资产承租合同", locked: false },
  { id: "tpl-rd", name: "研发技术采购", categoryL1: "采购", categoryL2: "研发技术类采购合同", locked: false },
  { id: "tpl-key", name: "重点客户锁字模板", categoryL1: "销售", categoryL2: "产品与服务销售合同", locked: true },
  { id: "tpl-settle", name: "结算补充协议", categoryL1: "销售", categoryL2: "合同补充协议", locked: false },
] as const;

export function usesInitiateSchema(keys: string[]) {
  const set = new Set(keys);
  return set.has("penaltyRatio") && set.has("contractType");
}

export function isGoodsContract(contractType: string, categoryL1 = "") {
  return /货物|采购|设备|产品/.test(`${contractType} ${categoryL1}`);
}

export function missingInitiateFields(fields: { key: string; value: string }[], contractType = "", categoryL1 = "") {
  const map = new Map(fields.map((field) => [field.key, field.value.trim()]));
  const goods = isGoodsContract(contractType || map.get("contractType") || "", categoryL1);
  const missing: string[] = [];
  for (const field of INITIATE_FIELDS) {
    if (field.key === "effectiveDate" || field.key === "projectRef") continue;
    if (field.key === "deliveryPlace" && !goods) continue;
    if (!field.required && field.key !== "deliveryPlace") continue;
    if (field.key === "deliveryPlace" && goods && !map.get(field.key)) missing.push(field.label);
    else if (field.required && !map.get(field.key)) missing.push(field.label);
  }
  return missing;
}

export function confidenceTone(confidence: number) {
  if (confidence >= 0.9) return "high" as const;
  if (confidence >= 0.7) return "mid" as const;
  return "low" as const;
}
