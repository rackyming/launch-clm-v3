import "./load-env";
import { PrismaClient } from "@prisma/client";
import { FIELD_DEFS, RULES, CLEAN_EXPORT_CHECKS } from "../src/domain/catalog";
import { formalityIndex } from "../src/domain/formality";
import { DEMO_PASSWORD, hashPassword } from "../src/server/password";
import { createCenterRecord, ensureDefaultCenter } from "./provision-centers";

const prisma = new PrismaClient();
const day = 86400000;
const now = new Date("2026-12-13T02:00:00+08:00");

async function main() {
  await wipe();
  await prisma.legalEntity.create({ data: { id: "le-yz", name: "深圳市元征科技股份有限公司", code: "YZ", uscc: "9144030071526726XG" } });
  await prisma.legalEntity.create({ data: { id: "le-south", name: "元征科技（华南）有限公司", code: "YZ-S", uscc: "91440101MA5C0S0UTH" } });
  await prisma.legalEntity.create({ data: { id: "le-os", name: "元征国际（海外事业部）", code: "YZ-O", uscc: "91440300MA5C0SOVER" } });
  const depts: [string, string, string][] = [
    ["d-sales1", "销售一部", "le-yz"],
    ["d-market", "销售市场部", "le-yz"],
    ["d-legal", "法务部", "le-yz"],
    ["d-finance", "财务部", "le-yz"],
    ["d-mgmt", "销售管理小组", "le-yz"],
    ["d-ceo", "总经办", "le-yz"],
    ["d-admin", "行政部", "le-yz"],
    ["d-audit", "审计部", "le-yz"],
    ["d-proc", "流程管理部", "le-yz"],
    ["d-it", "信息技术部", "le-yz"],
    ["d-south-sales", "华南销售部", "le-south"],
    ["d-os-sales", "海外销售部", "le-os"],
  ];
  for (const [id, name, legalEntityId] of depts) await prisma.department.create({ data: { id, name, legalEntityId } });
  await ensureDefaultCenter(prisma);
  await prisma.systemConfig.createMany({
    data: [
      { key: "multi_center_enabled", value: "false" },
      { key: "default_center_code", value: "default" },
    ],
  });
  await prisma.centerOrgScope.create({ data: { id: "scope-default", centerId: "center-default", legalEntityId: "le-yz" } });

  const users: [string, string, string, string, string, string, string, string, string][] = [
    ["user-wang", "王晓峰", "ROLE-01", "合同经办人", "d-sales1", "le-yz", "wangxf@launch.com", "center-default", "USER"],
    ["user-li", "李卫东", "ROLE-02", "业务线负责人", "d-market", "le-yz", "liwd@launch.com", "center-default", "USER"],
    ["user-zhao", "赵敏", "ROLE-03", "部门经理", "d-market", "le-yz", "zhaom@launch.com", "center-default", "USER"],
    ["user-chen", "陈静", "ROLE-04", "法务审查人", "d-legal", "le-yz", "chenj@launch.com", "center-default", "USER"],
    ["user-liu", "刘磊", "ROLE-05", "财务代表", "d-finance", "le-yz", "liul@launch.com", "center-default", "USER"],
    ["user-huang", "黄兆欢", "ROLE-06", "销售管理小组组长", "d-mgmt", "le-yz", "huangzh@launch.com", "center-default", "USER"],
    ["user-xu", "徐向民", "ROLE-06", "销售管理小组成员", "d-mgmt", "le-yz", "xuxm@launch.com", "center-default", "USER"],
    ["user-dong", "董璟华", "ROLE-06", "管理小组成员", "d-mgmt", "le-yz", "dongjh@launch.com", "center-default", "USER"],
    ["user-sun", "孙健", "ROLE-03", "合同干系人", "d-legal", "le-yz", "sunj@launch.com", "center-default", "USER"],
    ["user-guo", "郭锋", "ROLE-07", "授权签署人", "d-ceo", "le-yz", "guof@launch.com", "center-default", "USER"],
    ["user-chair", "刘国柱", "ROLE-06", "董事长", "d-ceo", "le-yz", "liugz@launch.com", "center-default", "USER"],
    ["user-seal", "周敏", "ROLE-08", "行政印章管理员", "d-admin", "le-yz", "zhoum@launch.com", "center-default", "USER"],
    ["user-arch", "何倩", "ROLE-09", "档案台账管理员", "d-admin", "le-yz", "heq@launch.com", "center-default", "USER"],
    ["user-audit", "程驰", "ROLE-10", "审计监管人员", "d-audit", "le-yz", "chengc@launch.com", "center-default", "USER"],
    ["user-cfg", "林元稳", "ROLE-11", "业务配置管理员", "d-proc", "le-yz", "linyw@launch.com", "center-default", "USER"],
    ["user-it", "石彦琛", "ROLE-12", "IT 运维与安全管理员", "d-it", "le-yz", "shiyz@launch.com", "center-default", "USER"],
    ["user-super", "赵衡", "ROLE-10", "超级管理员", "d-audit", "le-yz", "super@launch.com", "center-default", "SUPER_ADMIN"],
    ["user-admin-hq", "周启明", "ROLE-10", "总部中心管理员", "d-admin", "le-yz", "admin.hq@launch.com", "center-default", "CENTER_ADMIN"],
  ];
  const whitelist = JSON.stringify(["ROLE-01", "ROLE-02", "ROLE-03", "ROLE-04", "ROLE-05", "ROLE-06", "ROLE-07", "ROLE-08", "ROLE-09", "ROLE-10"]);
  for (const [id, name, roleCode, title, departmentId, legalEntityId, email, homeCenterId, accountKind] of users) {
    const password = hashPassword(DEMO_PASSWORD);
    await prisma.user.create({
      data: { id, name, roleCode, title, departmentId, legalEntityId, email, homeCenterId, accountKind, passwordHash: password.hash, passwordSalt: password.salt },
    });
  }
  await prisma.centerAdminScope.create({
    data: { id: "adm-default", userId: "user-admin-hq", centerId: "center-default", roleWhitelist: whitelist },
  });

  const parties: [string, string, string, boolean, boolean][] = [
    ["cp-byd", "比亚迪汽车工业有限公司", "91440300715200001A", true, true],
    ["cp-weichai", "潍柴动力股份有限公司", "91370000745600002B", true, true],
    ["cp-catl", "宁德时代新能源科技股份有限公司", "91350900789000003C", true, true],
    ["cp-wanke", "深圳市万厦置业服务有限公司", "91440300123400004D", false, false],
    ["cp-yuechi", "广州市粤驰汽车服务有限公司", "91440101567800005E", false, true],
    ["cp-wuling", "上汽通用五菱汽车股份有限公司", "91450200678900006F", true, true],
    ["cp-gw", "长城汽车股份有限公司", "91130600711100007G", true, false],
    ["cp-geely", "吉利汽车有限公司", "91330000722200008H", true, false],
    ["cp-df", "东风商用车有限公司", "91420000733300009J", false, false],
  ];
  for (const [id, name, uscc, keyCustomer, monitored] of parties) {
    await prisma.counterparty.create({ data: { id, name, uscc, keyCustomer, monitored, status: "存续", legalPerson: "（工商登记）" } });
  }

  const bydBody = [
    "比亚迪售后设备年度维保补充协议",
    "甲方（买方）：比亚迪汽车工业有限公司",
    "乙方（卖方）：深圳市元征科技股份有限公司",
    "为比亚迪全国 312 家售后网点的 X-431 诊断设备提供 2027 年度维保与季度巡检。主合同 YZ-XS-2025-0452 已履约 11 个月、回款正常。本补充协议新增 4 小时响应与备件按实结算。",
    "第 4.3 条 甲方应于每季度结束后 30 日内支付当季维保费用。",
    "第 5.2 条 每次巡检完成后由甲方组织验收。",
    "第 6.1 条 备件质保期 6 个月。",
    "第 7.2 条 乙方接到报修后 4 小时内响应，24 小时内到场。",
    "第 8 条 乙方迟延提供维保服务的，每逾期一日按年度服务费的 0.5% 支付违约金。",
    "附件二 备件费用按实际发生结算。",
    "第 11 条 争议提交深圳国际仲裁院仲裁。",
  ].join("\n");

  await contract({
    id: "c-byd",
    contractNo: "YZ-XS-2026-0452-B01",
    name: "比亚迪售后设备年度维保补充协议",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "合同补充协议",
    relationType: "SUPPLEMENT",
    parentContractId: "c-byd-main",
    pricingMode: "FIXED",
    originalAmount: 286000,
    approvalAmount: 286000,
    amountTier: "MID_100K_500K",
    amountBasis: "固定含税金额",
    upperAmountText: "人民币贰拾捌万陆仟元整",
    status: "DECIDING",
    currentNode: "NODE-05",
    businessLine: "SALES",
    urgent: true,
    urgentReason: "售后网点停机窗口仅剩 3 日",
    isKeyCustomer: true,
    background: "为比亚迪全国 312 家售后网点的 X-431 诊断设备提供 2027 年度维保与季度巡检。主合同已履约 11 个月、回款正常。本补充协议新增 4 小时响应与备件按实结算。",
    bodyText: bydBody,
    expiryDate: "2027-12-31",
  });
  await contract({
    id: "c-byd-main",
    contractNo: "YZ-XS-2025-0452",
    name: "比亚迪售后设备年度维保合同",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 960000,
    approvalAmount: 960000,
    amountTier: "GE_500K",
    status: "PERFORMING",
    currentNode: "NODE-11",
    businessLine: "SALES",
    isKeyCustomer: true,
    background: "主合同，补充协议所依附。",
    bodyText: "比亚迪售后设备年度维保合同。质保、验收、发票、违约、付款条款齐备。甲方逾期付款违约金按日万分之五。",
  });
  await prisma.contractRelation.create({ data: { id: "rel-byd", fromId: "c-byd", toId: "c-byd-main", type: "SUPPLEMENT", note: "2026 维保补充" } });

  const weichaiBody = [
    "潍柴动力 2027 年度诊断设备框架采购协议",
    "甲方（买方）：潍柴动力股份有限公司",
    "乙方（卖方）：深圳市元征科技股份有限公司",
    "第一条 合同内容 乙方向甲方升级 X-431 系列汽车诊断设备及配套软件升级服务，具体型号、数量以甲方订单为准。",
    "第二条 合同金额 本合同项下年度采购预估上限为人民币叁佰捌拾陆万元整（¥3,860,000.00），含税，其中硬件适用 13% 税率、软件升级服务适用 6% 税率。",
    "第三条 交付 乙方应在收到订单后 15 个工作日内完成交付，并提供出厂检验报告。",
    "第四条 结算 甲方按月对账，于验收合格且收到发票之日起 60 日内付款，本协议不设预付款。",
    "第五条 质保 质保期 12 个月，自验收合格之日起算；甲方有权扣留每笔订单金额 5% 作为质保金。",
    "第六条 期限 本协议自双方签章之日起生效，有效期至 2027 年 12 月 31 日。",
    "第七条 争议 因本合同引起的争议，提交甲方所在地潍坊市有管辖权的人民法院诉讼解决。",
  ].join("\n");
  await contract({
    id: "c-weichai-base",
    contractNo: "YZ-XS-2025-0391",
    name: "潍柴动力 2026 年度诊断设备框架采购协议",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "BASELINE",
    pricingMode: "FRAMEWORK",
    estimatedCap: 3420000,
    approvalAmount: 3420000,
    amountTier: "GE_500K",
    status: "PERFORMING",
    currentNode: "NODE-11",
    businessLine: "SALES",
    isKeyCustomer: true,
    background: "已确认为改编基准版。",
    bodyText: "潍柴动力 2026 年度框架。预估上限人民币叁佰肆拾贰万元整。",
  });
  await contract({
    id: "c-weichai",
    contractNo: "YZ-XS-2026-0518",
    name: "潍柴动力 2027 年度诊断设备框架采购协议",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "RENEWAL",
    parentContractId: "c-weichai-base",
    pricingMode: "FRAMEWORK",
    estimatedCap: 3860000,
    approvalAmount: 3860000,
    amountTier: "GE_500K",
    amountBasis: "未定额按预估上限（RT-09）",
    upperAmountText: "人民币叁佰捌拾陆万元整",
    status: "FIELD_CONFIRMING",
    currentNode: "NODE-01",
    businessLine: "SALES",
    isKeyCustomer: true,
    simpleChannel: true,
    taxHardware: 0.13,
    taxService: 0.06,
    prepayRatio: 0,
    retentionRatio: 0.05,
    warrantyMonths: 12,
    paymentDays: 60,
    background: "重点客户续签。仅调整数量、单价、金额、期限与交付计划，金额同档，作为 K1 简易通道候选。",
    bodyText: weichaiBody,
    expiryDate: "2027-12-31",
  });

  const fieldValues = [
    ["contractName", "潍柴动力 2027 年度诊断设备框架采购协议", 0.98, true],
    ["categoryL1", "销售", 0.97, true],
    ["categoryL2", "产品与服务销售合同", 0.93, true],
    ["ourEntity", "深圳市元征科技股份有限公司", 0.99, true],
    ["counterparty", "潍柴动力股份有限公司", 0.96, true],
    ["uscc", "91370000745600002B", 0.99, true],
    ["pricingMode", "框架", 0.96, true],
    ["amount", "¥3,860,000 · 预估上限", 0.88, false],
    ["currency", "人民币 CNY", 0.99, true],
    ["tax", "硬件 13% · 软件升级服务 6%", 0.82, false],
    ["prepay", "无预付款", 0.9, true],
    ["payPlan", "月对账 · 验收合格且收票后 60 日", 0.79, false],
    ["deliveryPlan", "订单下达后 15 个工作日内交付", 0.86, false],
    ["signDate", "待签署（允许为空）", 0.94, true],
    ["effective", "双方签章之日起生效", 0.97, true],
    ["expiry", "2027-12-31", 0.98, true],
    ["warranty", "质保 12 个月 · 质保金 5%", 0.84, false],
    ["dispute", "诉讼 · 潍坊市（对方所在地）", 0.91, false],
  ];
  for (const def of FIELD_DEFS) {
    const row = fieldValues[def.seq - 1];
    await prisma.contractField.create({
      data: { id: `fld-wc-${def.seq}`, contractId: "c-weichai", seq: def.seq, key: def.key, label: def.label, value: String(row[0] === def.key ? row[1] : row[1]), confidence: Number(row[2]), confirmed: Boolean(row[3]), source: "AI" },
    });
  }

  await contract({
    id: "c-catl",
    contractNo: "YZ-XS-2026-0602",
    name: "宁德时代电池包检测漏液软件定制开发",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与软件开发定制合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 620000,
    approvalAmount: 620000,
    amountTier: "GE_500K",
    status: "COUNTERSIGNING",
    currentNode: "NODE-03",
    businessLine: "SALES",
    aiIncomplete: true,
    prepayRatio: 0.2,
    background: "定制开发。预付款低于 30%，且外部信用数据超时。",
    bodyText: "甲方：宁德时代新能源科技股份有限公司\n乙方：深圳市元征科技股份有限公司\n软件定制开发。付款按里程碑，预付款 20%。质保 12 个月。验收见附件。发票 6%。违约责任另附。",
  });
  await contract({
    id: "c-property",
    contractNo: "YZ-CG-2026-0188",
    name: "坂田基地 3 号楼物业服务合同",
    ownerId: "user-wang",
    departmentId: "d-admin",
    categoryL1: "采购",
    categoryL2: "服务类采购合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 86400,
    approvalAmount: 86400,
    amountTier: "LT_100K",
    upperAmountText: "人民币捌万陆仟肆佰元整",
    status: "BUSINESS_REVIEW",
    currentNode: "NODE-04",
    businessLine: "PROCUREMENT",
    background: "基地物业年度服务，金额低于 10 万，业务线终审。",
    bodyText: "物业服务。付款按月。质保不适用。验收按月巡检。发票 6%。违约金按日万分之三。付款期限 30 日内。",
  });
  await contract({
    id: "c-dealer",
    contractNo: "YZ-XS-2026-0330",
    name: "华南区汽修连锁经销商协议",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "经销商协议",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 420000,
    approvalAmount: 420000,
    amountTier: "MID_100K_500K",
    status: "PERFORMING",
    currentNode: "NODE-11",
    businessLine: "SALES",
    background: "履约中。相对方出现资信告警。",
    bodyText: "经销商协议。质保、验收、发票、违约、付款齐备。甲方逾期付款违约金按日万分之五。",
    expiryDate: "2027-06-30",
  });
  await contract({
    id: "c-wuling",
    contractNo: "YZ-XS-2026-0701",
    name: "上汽通用五菱 X-431 诊断仪执行订单",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "FRAMEWORK_ORDER",
    parentContractId: "c-weichai-base",
    pricingMode: "FIXED",
    originalAmount: 198000,
    approvalAmount: 198000,
    amountTier: "FRAMEWORK_ORDER",
    status: "SCREENING",
    currentNode: "NODE-02",
    businessLine: "SALES",
    isKeyCustomer: true,
    background: "框架内执行订单，额度内且条款未偏离。",
    bodyText: "执行订单。关联有效框架。质保、验收、发票、违约、付款条款与框架一致。甲方逾期付款违约金按日万分之五。",
  });
  await contract({
    id: "c-gw",
    contractNo: "YZ-XS-2026-0210",
    name: "长城汽车 ADAS 标定设备销售合同",
    ownerId: "user-li",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 560000,
    approvalAmount: 560000,
    amountTier: "GE_500K",
    status: "APPROVED",
    currentNode: "NODE-07",
    businessLine: "SALES",
    isKeyCustomer: true,
    background: "业务线已同意，等待法务最终稿。",
    bodyText: "ADAS 标定设备销售。条款齐备。甲方逾期付款违约金按日万分之五。",
  });
  await contract({
    id: "c-geely",
    contractNo: "YZ-XS-2026-0199",
    name: "吉利汽车售后技师培训服务协议",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 128000,
    approvalAmount: 128000,
    amountTier: "MID_100K_500K",
    status: "RETURNED",
    currentNode: "NODE-01",
    businessLine: "SALES",
    background: "表单金额与正文大写不一致，已退回补正。",
    bodyText: "培训服务协议。正文大写为人民币壹拾万元整，表单为 128,000。",
    upperAmountText: "人民币壹拾万元整",
  });
  await contract({
    id: "c-df",
    contractNo: "YZ-XS-2026-0112",
    name: "东风商用车诊断软件年度升级服务合同",
    ownerId: "user-wang",
    departmentId: "d-market",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 76000,
    approvalAmount: 76000,
    amountTier: "LT_100K",
    status: "FINAL_LOCKED",
    currentNode: "NODE-08",
    businessLine: "SALES",
    finalCode: "LOCK-YZ-XS-2026-0112-V1-demo",
    background: "10 万以下终审已通过，定稿待用印。",
    bodyText: "年度升级服务。质保 12 个月自验收合格之日起算。验收于交付后 10 日内。发票 6%。违约及甲方逾期付款违约金已约定。付款 30 日内。",
  });

  await link("c-byd", "cp-byd");
  await link("c-byd-main", "cp-byd");
  await link("c-weichai", "cp-weichai");
  await link("c-weichai-base", "cp-weichai");
  await link("c-catl", "cp-catl");
  await link("c-property", "cp-wanke");
  await link("c-dealer", "cp-yuechi");
  await link("c-wuling", "cp-wuling");
  await link("c-gw", "cp-gw");
  await link("c-geely", "cp-geely");
  await link("c-df", "cp-df");

  const bydClauses = [
    ["8", "第 8 条", "乙方迟延提供维保服务的，每逾期一日按年度服务费的 0.5% 支付违约金。", "high"],
    ["4.3", "第 4.3 条", "甲方应于每季度结束后 30 日内支付当季维保费用。", "mid"],
    ["5.2", "第 5.2 条", "每次巡检完成后由甲方组织验收。", "mid"],
    ["att2", "附件二", "备件费用按实际发生结算。", "mid"],
    ["6.1", "第 6.1 条", "备件质保期 6 个月。", "low"],
    ["7.2", "第 7.2 条", "乙方接到报修后 4 小时内响应，24 小时内到场。", "exposure"],
  ];
  for (const [no, title, text, highlight] of bydClauses) {
    await prisma.clause.create({ data: { id: `cl-byd-${no}`, contractId: "c-byd", no, title, text, highlight } });
  }
  for (const [no, title] of [["1", "合同内容"], ["2", "金额与税率"], ["3", "交付"], ["4", "结算"], ["5", "质保"], ["6", "期限"], ["7", "争议"]] as const) {
    const line = weichaiBody.split("\n").find((row) => row.includes(title.slice(0, 2))) || title;
    await prisma.clause.create({ data: { id: `cl-wc-${no}`, contractId: "c-weichai", no, title, text: line, highlight: "" } });
  }

  await prisma.approvalInstance.create({
    data: { id: "ins-byd", contractId: "c-byd", roundNo: 1, status: "DECIDING", summary: "有条件可签。建议在知悉 1 项已接受风险与 1 项保留敞口后同意。", routeJson: JSON.stringify({ line: "SALES", tier: "MID_100K_500K", decisionLayer: "销售管理小组" }) },
  });
  const span = 3.6 * day;
  const done = (id: string, assignee: string, role: string, node: string, name: string, kind: string) =>
    prisma.approvalTask.create({
      data: { id, instanceId: "ins-byd", contractId: "c-byd", nodeCode: node, nodeName: name, assigneeId: assignee, roleCode: role, status: "DONE", kind, createdAt: new Date(now.getTime() - 5 * day), completedAt: new Date(now.getTime() - 5 * day + span) },
    });
  await done("tsk-zhao", "user-zhao", "ROLE-03", "NODE-03", "专业会签", "COUNTERSIGN");
  await done("tsk-liu", "user-liu", "ROLE-05", "NODE-03", "专业会签", "COUNTERSIGN");
  await done("tsk-sun", "user-sun", "ROLE-03", "NODE-03", "专业会签", "COUNTERSIGN");
  await done("tsk-chen", "user-chen", "ROLE-04", "NODE-03", "专业会签", "COUNTERSIGN");
  await done("tsk-li-biz", "user-li", "ROLE-02", "NODE-04", "业务线审阅", "BUSINESS");
  await prisma.approvalTask.create({ data: { id: "tsk-xu", instanceId: "ins-byd", contractId: "c-byd", nodeCode: "NODE-05", nodeName: "销售管理小组", assigneeId: "user-xu", roleCode: "ROLE-06", status: "DONE", kind: "VOTE", isChair: false, createdAt: new Date(now.getTime() - 5 * day), completedAt: new Date(now.getTime() - 5 * day + span) } });
  await prisma.approvalOpinion.createMany({
    data: [
      ["op-zhao", "tsk-zhao", "user-zhao", "赵敏", "部门经理", "AGREE", "巡检频次与网点数与销售口径一致", "COUNTERSIGN"],
      ["op-liu", "tsk-liu", "user-liu", "刘磊", "财务代表", "AGREE", "RULE-21 备件结算补 30 日付款节点", "COUNTERSIGN"],
      ["op-sun", "tsk-sun", "user-sun", "孙健", "合同干系人", "AGREE", "4 小时响应已函区域服务商兜底，已纳入敞口", "COUNTERSIGN"],
      ["op-chen", "tsk-chen", "user-chen", "陈静", "法务", "AGREE", "RULE-23 接受风险（授权归口），保留 7.2 条敞口", "COUNTERSIGN"],
      ["op-li", "tsk-li-biz", "user-li", "李卫东", "业务线负责人", "AGREE", "售后窗口紧急，同意进入销售管理小组", "BUSINESS"],
      ["op-xu", "tsk-xu", "user-xu", "徐向民", "成员", "APPROVE", "知悉已接受风险与保留敞口", "VOTE"],
    ].map(([id, taskId, userId, userName, userTitle, conclusion, reason, kind]) => ({ id, instanceId: "ins-byd", taskId, userId, userName, userTitle, conclusion, reason, kind })),
  });
  await prisma.approvalTask.create({ data: { id: "tsk-dong", instanceId: "ins-byd", contractId: "c-byd", nodeCode: "NODE-05", nodeName: "销售管理小组", assigneeId: "user-dong", roleCode: "ROLE-06", status: "PENDING", kind: "VOTE", dueAt: new Date(now.getTime() + 26 * 3600000) } });
  await prisma.approvalTask.create({ data: { id: "tsk-huang", instanceId: "ins-byd", contractId: "c-byd", nodeCode: "NODE-05", nodeName: "销售管理小组", assigneeId: "user-huang", roleCode: "ROLE-06", status: "PENDING", kind: "VOTE", isChair: true, dueAt: new Date(now.getTime() + 20 * 3600000) } });
  await prisma.approvalTask.create({ data: { id: "tsk-li-follow", instanceId: "ins-byd", contractId: "c-byd", nodeCode: "NODE-05", nodeName: "销售管理小组", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "FOLLOW", dueAt: new Date(now.getTime() + 3.33 * 3600000) } });

  await prisma.riskPackage.create({ data: { id: "pkg-chen", contractId: "c-byd", assigneeId: "user-chen", nodeCode: "NODE-03", status: "SUBMITTED" } });
  const risks = [
    ["rsk-23", "RULE-23", "销售-违约责任：权利义务不对等", "HIGH", "ACCEPTED", "第 8 条", "只约定乙方迟延交付违约金，未约定甲方逾期付款违约金。", "ACCEPT", "对方拒绝对称违约金。法务授权归口接受，潜在损失以未付金额为限，并要求董事长知悉。"],
    ["rsk-09", "RULE-09", "未约定买方逾期付款违约金率", "MID", "RESOLVED", "第 4.3 条", "付款条款未写逾期违约金率。", "FIXED", "已在内部版本补记财务口径，对外版本仍待对方确认。"],
    ["rsk-12", "RULE-12", "未列示具体验收时间或期限", "MID", "RESOLVED", "第 5.2 条", "巡检验收未写日历期限。", "NO_RISK", "巡检以工单关闭为准，现场可执行，不构成交付验收空洞。"],
    ["rsk-21", "RULE-21", "未明示具体验收时间或期间", "MID", "RESOLVED", "附件二", "备件按实结算未单列付款节点。", "NO_RISK", "备件沿用第 4.3 条 30 日付款节点，不另设账期。"],
    ["rsk-13", "RULE-13", "未明确“验收合格之日”起算", "LOW", "RESOLVED", "第 6.1 条", "备件质保起算点未写验收合格之日。", "FIXED", "已改为自甲方签收之日起算，并回写版本。"],
    ["rsk-16", "RULE-16", "企查查画像需人工核对", "LOW", "RESOLVED", "资信", "AI 未完成（需人工核对）后已补查。", "NO_RISK", "补查结果存续、无失信，不阻断。"],
  ];
  for (const [id, ruleCode, title, level, status, clauseRef, detail, action, reason] of risks) {
    await prisma.riskItem.create({
      data: { id, contractId: "c-byd", packageId: "pkg-chen", ruleCode, title, level, status, dimension: "销售", clauseRef, detail, suggestion: level === "HIGH" ? "建议增补甲方逾期付款违约金，对称到日万分之五。" : "按财务口径核对。", confidence: level === "HIGH" ? 0.93 : 0.86, aiIncomplete: ruleCode === "RULE-16", action, reason, disposeBy: "user-chen" },
    });
  }
  await prisma.riskItem.create({
    data: { id: "rsk-catl", contractId: "c-catl", ruleCode: "RULE-08", title: "软件开发预付款低于 30%", level: "HIGH", status: "PENDING", dimension: "结算", clauseRef: "付款", detail: "定制开发预付款 20%，低于 30%。", suggestion: "将预付款上调至 30% 或增加里程碑担保。", aiIncomplete: true },
  });
  await prisma.nonHitItem.createMany({
    data: [
      { id: "nh-1", packageId: "pkg-chen", ruleCode: "RULE-01", title: "主体与文本一致性", read: false },
      { id: "nh-2", packageId: "pkg-chen", ruleCode: "RULE-19", title: "其他非财务风险（知识产权侵权）", read: false },
    ],
  });

  await prisma.readSession.create({ data: { id: "read_c-byd_user-huang", contractId: "c-byd", userId: "user-huang", taskId: "tsk-huang", elapsedMs: 8000, contextExpanded: true, h5Pulls: 1 } });
  await prisma.readSession.create({ data: { id: "read_c-byd_user-chen", contractId: "c-byd", userId: "user-chen", taskId: "tsk-chen", elapsedMs: 15000, contextExpanded: true, h5Pulls: 0 } });

  await prisma.dingtalkCard.create({
    data: { id: "card-huang", contractId: "c-byd", userId: "user-huang", taskId: "tsk-huang", status: "NEED_H5", payloadJson: JSON.stringify({ title: "比亚迪售后设备年度维保补充协议", amount: 286000, tier: "10-50万" }) },
  });

  const our43 = "甲方应于每季度结束后 30 日内支付当季维保费用。";
  const their43 = "甲方应于每季度结束后且收到合格发票之日起 60 日内支付当季维保费用。";
  await prisma.cleanExport.create({
    data: {
      id: "exp-byd",
      contractId: "c-byd",
      versionNo: 4,
      initiatorId: "user-wang",
      reviewerId: "user-chen",
      status: "EXPORTED",
      fileName: "YZ-XS-2026-0452-B01_比亚迪维保补充协议_对外清洁版.docx",
      bodyText: bydBody,
      hash: "a7c91e",
      checklistJson: JSON.stringify(CLEAN_EXPORT_CHECKS.map((item) => ({ ...item, pass: true, note: "通过" }))),
    },
  });
  await prisma.counterpartyReturn.create({ data: { id: "ret-byd", contractId: "c-byd", exportId: "exp-byd", fileName: "比亚迪回传_维保补充协议_1211.docx", receivedAt: "2026-12-11", sourceNote: "对方采购部邮件", status: "COMPARED" } });
  const diffs = [
    ["4.3", "MODIFY", our43, their43, "HIGH", "回款周期由 30 日延长至 60 日，且增加“收到合格发票”前置条件，触及 RULE-21，回款风险上升。", "PENDING"],
    ["8.3", "DELETE", "每逾期一日按未付金额的万分之五向乙方支付违约金。", "", "HIGH", "对方删除我方逾期付款违约金，权利义务不对等上升。", "PENDING"],
    ["7.2", "MODIFY", "乙方接到报修后 8 小时内响应、48 小时内到场。", "乙方接到报修后 4 小时内响应，24 小时内到场。", "MID", "响应时限收紧。对方拒绝把保留敞口写成我方原 8 小时口径。", "EXPOSURE"],
    ["11", "MODIFY", "争议提交深圳国际仲裁院仲裁。", "争议由合同签订地有管辖权的人民法院管辖。", "MID", "管辖从深圳仲裁改为对方所在地诉讼。", "PENDING"],
    ["2.1", "ADD", "", "服务网点见附件三《服务网点清单》。", "LOW", "新增附件引用，附件三已随附。", "ACCEPTED"],
  ];
  for (const [clauseNo, changeType, ourText, theirText, riskLevel, aiComment, status] of diffs) {
    await prisma.diffItem.create({ data: { id: `dif-${clauseNo}`, contractId: "c-byd", returnId: "ret-byd", clauseNo, changeType, ourText, theirText, riskLevel, aiComment, status, reason: status === "ACCEPTED" ? "附件三已核" : status === "EXPOSURE" ? "对方拒绝放宽，区域服务商兜底" : "" } });
  }

  await prisma.amountCheck.create({ data: { id: "amt-byd", contractId: "c-byd", upper: "人民币贰拾捌万陆仟元整", lower: 286000, linesSum: 286000, consistent: true, note: "大写、小写、明细一致" } });
  await prisma.finalLock.create({ data: { id: "lock-df", contractId: "c-df", code: "LOCK-YZ-XS-2026-0112-V1-demo", hash: "dfhash0011", versionNo: 1, lockedBy: "user-chen" } });
  const pages = [1, 2, 3, 4].map((page) => ({ page, qr: `YZ|YZ-XS-2026-0112|P${page}|dfhash00`, lock: "dfhash0011" }));
  await prisma.printBatch.create({ data: { id: "prn-df", contractId: "c-df", pages: 4, copies: 2, status: "READY", pagesJson: JSON.stringify(pages) } });

  await prisma.performancePlan.createMany({
    data: [
      { id: "plan-1", contractId: "c-dealer", title: "Q1 设备铺货", due: "2026-03-31", amount: 140000, status: "DONE", kind: "DELIVER", confirmed: true },
      { id: "plan-2", contractId: "c-dealer", title: "Q2 回款", due: "2026-06-30", amount: 140000, status: "DUE", kind: "PAY", confirmed: true },
      { id: "plan-3", contractId: "c-byd-main", title: "年度维保尾款", due: "2026-12-31", amount: 240000, status: "OPEN", kind: "PAY", confirmed: true },
    ],
  });
  await prisma.financeTxn.create({ data: { id: "txn-1", contractId: "c-dealer", direction: "IN", amount: 140000, voucherNo: "AR-2026-0312", status: "POSTED", date: "2026-03-18" } });
  await prisma.invoice.create({ data: { id: "inv-1", contractId: "c-dealer", amount: 140000, taxRate: 0.13, no: "INV-4403-0312", status: "ISSUED" } });
  await prisma.archiveRecord.create({ data: { id: "arc-dealer", contractId: "c-dealer", location: "坂田档案库 A-14", originals: 2, financeCopy: true, status: "ARCHIVED", due: "2026-04-01" } });
  await prisma.performanceIssue.create({ data: { id: "iss-1", contractId: "c-dealer", title: "华南两家网点延迟验收", status: "OPEN", ownerId: "user-wang", detail: "对方以店面装修为由推迟验收，未超合同宽限。" } });

  await prisma.creditSnapshot.createMany({
    data: [
      { id: "qcc-byd", counterpartyId: "cp-byd", contractId: "c-byd", status: "存续", dishonest: 0, abnormal: 0, lawsuits: 1, penalty: 0, highRisk: false, summary: "无高风险告警。大小写、明细、表单一致。", source: "MOCK" },
      { id: "qcc-wc", counterpartyId: "cp-weichai", contractId: "c-weichai", status: "存续", dishonest: 0, abnormal: 0, lawsuits: 0, penalty: 0, highRisk: false, summary: "存续。失信被执行 0，经营异常 0，近 90 天无行政处罚。", source: "MOCK" },
    ],
  });
  await prisma.monitoringAlert.create({ data: { id: "alt-yuechi", counterpartyId: "cp-yuechi", contractId: "c-dealer", level: "HIGH", title: "粤驰被列入经营异常名录", status: "OPEN", reason: "" } });

  await prisma.approvalInstance.create({ data: { id: "ins-prop", contractId: "c-property", roundNo: 1, status: "BUSINESS_REVIEW", summary: "10 万以下，部门负责人终审", routeJson: "{}" } });
  await prisma.approvalTask.create({ data: { id: "tsk-prop", instanceId: "ins-prop", contractId: "c-property", nodeCode: "NODE-04", nodeName: "业务线终审", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "BUSINESS", dueAt: new Date(now.getTime() + 2 * day) } });
  await prisma.approvalInstance.create({ data: { id: "ins-catl", contractId: "c-catl", roundNo: 1, status: "COUNTERSIGNING", summary: "AI 未完成，需人工核对", routeJson: "{}" } });
  await prisma.approvalTask.create({ data: { id: "tsk-catl", instanceId: "ins-catl", contractId: "c-catl", nodeCode: "NODE-03", nodeName: "专业会签", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "COUNTERSIGN", dueAt: new Date(now.getTime() - 2 * 3600000) } });
  await prisma.riskPackage.create({ data: { id: "pkg-catl", contractId: "c-catl", assigneeId: "user-chen", nodeCode: "NODE-03", status: "OPEN" } });
  await prisma.riskItem.update({ where: { id: "rsk-catl" }, data: { packageId: "pkg-catl" } });
  await prisma.approvalTask.create({ data: { id: "tsk-wc", instanceId: "ins-prop", contractId: "c-weichai", nodeCode: "NODE-01", nodeName: "简易通道预判", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "FOLLOW", dueAt: new Date(now.getTime() + day) } });
  await prisma.approvalTask.create({ data: { id: "tsk-dealer", instanceId: "ins-prop", contractId: "c-dealer", nodeCode: "NODE-11", nodeName: "资信告警", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "ALERT", dueAt: new Date(now.getTime() + 20 * 3600000) } });
  await prisma.approvalTask.create({ data: { id: "tsk-wuling", instanceId: "ins-prop", contractId: "c-wuling", nodeCode: "NODE-02", nodeName: "AI 预审", assigneeId: "user-li", roleCode: "ROLE-02", status: "PENDING", kind: "FOLLOW", dueAt: new Date(now.getTime() + 3 * day) } });
  await prisma.approvalTask.create({ data: { id: "tsk-seal", instanceId: "ins-prop", contractId: "c-df", nodeCode: "NODE-08", nodeName: "用印核验", assigneeId: "user-seal", roleCode: "ROLE-08", status: "PENDING", kind: "SEAL", dueAt: new Date(now.getTime() + day) } });

  const signals = [
    ["user-zhao", "赵敏", 0.72, 0.4, 1, 0.2, 0.55, 0.2],
    ["user-xu", "徐向民", 0.22, 0.18, 0, 0.1, 0.05, 0.1],
    ["user-huang", "黄兆欢", 0.15, 0.35, 0, 0, 0, 0.82],
    ["user-chen", "陈静", 0.08, 0.12, 0, 0.05, 0, 0],
  ] as const;
  for (const [userId, userName, sig01, sig02, sig03, sig04, sig05, sig06] of signals) {
    const index = formalityIndex({ sig01, sig02, sig03, sig04, sig05, sig06 });
    await prisma.formalitySignal.create({ data: { id: `sig-${userId}`, userId, userName, contractId: "c-byd", sig01, sig02, sig03, sig04, sig05, sig06, indexScore: index.score, note: index.alerts ? "阅读时长贴近下限" : "" } });
  }

  for (const rule of RULES) {
    await prisma.ruleDef.create({
      data: { id: rule.code.toLowerCase(), code: rule.code, dimension: rule.dimension, question: rule.question, action: rule.action, execType: rule.exec, node: rule.node, ownerRole: rule.owner, partnerRole: rule.partner, degrade: rule.degrade, status: "PUBLISHED", version: 3, dsl: `rule ${rule.code} when contract.text matches`, basis: "V3.0 初始规则库", submittedBy: "user-chen", reviewedBy: "user-liu" },
    });
  }
  await prisma.ruleCandidate.create({ data: { id: "cand-1", title: "维保响应时限过短", cluster: "RULE-23", support: 6, status: "CLUSTERED", source: "FALSE_POSITIVE", note: "售后类合同中 4 小时响应被反复改写" } });
  await prisma.ruleBacktest.create({ data: { id: "bt-23", ruleCode: "RULE-23", sampleSize: 48, precision: 0.9, recall: 0.84, fp: 3, fn: 5, conclusion: "建议保持启用，措辞改写样本进入候选池" } });

  await prisma.importBatch.create({
    data: {
      id: "imp-1",
      name: "重点客户近两年合同",
      status: "CONFIRMED",
      createdBy: "user-cfg",
      items: {
        create: [
          { id: "imi-1", fileName: "潍柴2026框架.pdf", name: "潍柴动力 2026 年度诊断设备框架采购协议", counterparty: "潍柴动力股份有限公司", amount: 3420000, status: "BASELINE", baseline: true, contractId: "c-weichai-base", extractedJson: JSON.stringify({ name: "潍柴动力 2026 年度诊断设备框架采购协议", counterparty: "潍柴动力股份有限公司", amount: 3420000 }) },
          { id: "imi-2", fileName: "比亚迪主合同.pdf", name: "比亚迪售后设备年度维保合同", counterparty: "比亚迪汽车工业有限公司", amount: 960000, status: "CONFIRMED", baseline: false, contractId: "c-byd-main", extractedJson: "{}" },
          { id: "imi-3", fileName: "待确认-华南配件.docx", name: "华南配件年度框架", counterparty: "广州市粤驰汽车服务有限公司", amount: 88000, status: "PENDING", extractedJson: JSON.stringify({ name: "华南配件年度框架", counterparty: "广州市粤驰汽车服务有限公司", amount: 88000 }) },
        ],
      },
    },
  });

  const configs: [string, string][] = [
    ["k1.exemption", "true"],
    ["k1.exemptionDoc", "豁免-2026-法务-017"],
    ["k1.changed.c-weichai", "amount,quantity,term"],
    ["minReadSeconds", "15"],
    ["qcc.dailyQuota", "200"],
    ["qcc.monthlyQuota", "4000"],
    ["qcc.usedDay", "36"],
    ["qcc.usedMonth", "420"],
    ["qcc.forceCosign", "true"],
    ["qcc.warnRatio", "0.8"],
    ["qcc.frequency", "DAILY"],
    ["group.SALES", JSON.stringify([{ userId: "user-xu" }, { userId: "user-dong" }, { userId: "user-huang", chair: true }])],
    ["group.PROCUREMENT", JSON.stringify([{ userId: "user-dong" }, { userId: "user-liu" }, { userId: "user-huang", chair: true }])],
    ["group.TREASURY", JSON.stringify([{ userId: "user-liu" }, { userId: "user-dong" }, { userId: "user-huang", chair: true }])],
    ["group.HIMT", JSON.stringify([{ userId: "user-dong" }, { userId: "user-xu" }, { userId: "user-huang" }])],
    ["group.CHAIR", JSON.stringify([{ userId: "user-chair", chair: true }])],
  ];
  for (const [key, value] of configs) await prisma.integrationConfig.create({ data: { id: `cfg-${key}`, key, value } });

  await prisma.notificationEvent.createMany({
    data: [
      { id: "nt-1", userId: "user-li", title: "超时", body: "宁德时代定制开发合同已超时 2 小时，RULE-08 预付款 < 30% 命中高风险", channel: "INBOX", status: "OPEN" },
      { id: "nt-2", userId: "user-li", title: "补查", body: "RULE-16 企查查查询暂不可用，1 份合同已加入补查队列（不阻断提交）", channel: "INBOX", status: "OPEN" },
      { id: "nt-3", userId: "user-li", title: "续约", body: "潍柴 2027 年度框架处于 T-30 续约窗口，续签申请走简易通道预判", channel: "INBOX", status: "OPEN" },
      { id: "nt-4", userId: "user-li", title: "钉钉", body: "钉钉推送正常。本系统是唯一主审批引擎，卡片与待办状态实时一致（K4）", channel: "DINGTALK", status: "SENT" },
    ],
  });
  await prisma.auditEvent.createMany({
    data: [
      { id: "aud-1", actorId: "user-li", action: "同意", objectType: "contract", objectId: "c-gw", detail: "长城汽车 ADAS 标定设备销售合同 · NODE-04 业务线审阅", createdAt: new Date(now.getTime() - 8 * 3600000) },
      { id: "aud-2", actorId: "user-chen", action: "退回补正", objectType: "contract", objectId: "c-geely", detail: "吉利汽车售后技师培训服务协议 · 表单与正文不一致（ERR-DIFF-001）", createdAt: new Date(now.getTime() - 11 * 3600000) },
      { id: "aud-3", actorId: "user-li", action: "同意", objectType: "contract", objectId: "c-df", detail: "东风商用车诊断软件年度升级服务合同 · <10 万终审（RT-03）", createdAt: new Date(now.getTime() - 16 * 3600000) },
    ],
  });
  await prisma.matrixBinding.createMany({
    data: [
      { id: "mx-1", categoryL2: "产品与服务销售合同", rolesJson: JSON.stringify(["部门经理", "财务代表", "合同干系人", "法务"]), status: "PUBLISHED" },
      { id: "mx-2", categoryL2: "合同补充协议", rolesJson: JSON.stringify(["部门经理", "财务代表", "合同干系人", "法务"]), status: "PUBLISHED" },
    ],
  });
  await prisma.routeConfig.createMany({
    data: [
      { id: "rt-low", line: "SALES", tier: "LT_100K", nodesJson: JSON.stringify(["专业会签", "市场总监终审"]), status: "PUBLISHED" },
      { id: "rt-mid", line: "SALES", tier: "MID_100K_500K", nodesJson: JSON.stringify(["专业会签", "业务线", "销售管理小组"]), status: "PUBLISHED" },
      { id: "rt-high", line: "SALES", tier: "GE_500K", nodesJson: JSON.stringify(["专业会签", "业务线", "销售管理小组", "董事长"]), status: "PUBLISHED" },
    ],
  });
  await prisma.whitelistField.createMany({
    data: ["product/产品", "quantity/数量", "unitPrice/单价", "amount/金额", "term/期限", "deliveryPlan/交付计划", "contact/联系信息"].map((row) => {
      const [fieldKey, label] = row.split("/");
      return { id: `wl-${fieldKey}`, fieldKey, label };
    }),
  });
  await prisma.delegation.create({ data: { id: "del-1", fromId: "user-huang", toId: "user-dong", scope: "销售管理小组投票", until: "2026-12-31", status: "PAUSED" } });
  await prisma.orgSyncLog.create({ data: { id: "org-1", source: "local-snapshot", summary: "启动时载入 16 名用户 / 10 个部门，未配置 HR_SYNC_URL" } });

  if (process.env.SEED_MULTI_CENTER === "1") await seedMultiCenterFixture(whitelist);
  const multi = process.env.SEED_MULTI_CENTER === "1";
  await prisma.systemConfig.update({ where: { key: "multi_center_enabled" }, data: { value: multi ? "true" : "false" } });
  console.log(`seeded 元征合同风控 V3.0 · default center · multiCenter ${multi ? "on" : "off"} · demo password ${DEMO_PASSWORD}`);
}

async function seedMultiCenterFixture(whitelist: string) {
  await createCenterRecord(prisma, {
    id: "center-south",
    code: "south",
    name: "华南分子公司",
    brandTitle: "元征合同风控 · 华南分子公司",
    brandSubtitle: "元征科技（华南）有限公司",
  });
  await createCenterRecord(prisma, {
    id: "center-overseas",
    code: "overseas",
    name: "海外事业部",
    brandTitle: "元征合同风控 · 海外事业部",
    brandSubtitle: "Launch Overseas Division",
  });
  await prisma.centerOrgScope.createMany({
    data: [
      { id: "scope-south", centerId: "center-south", legalEntityId: "le-south" },
      { id: "scope-os", centerId: "center-overseas", legalEntityId: "le-os" },
    ],
  });
  await prisma.centerRoleMap.update({
    where: { centerId_roleCode: { centerId: "center-south", roleCode: "ROLE-04" } },
    data: { dataBoundary: "DEPARTMENT" },
  });
  const extra: [string, string, string, string, string, string, string, string, string][] = [
    ["user-admin-south", "陈启南", "ROLE-10", "华南中心管理员", "d-south-sales", "le-south", "admin.south@launch.com", "center-south", "CENTER_ADMIN"],
    ["user-south", "王华南", "ROLE-01", "华南合同经办人", "d-south-sales", "le-south", "south.wang@launch.com", "center-south", "USER"],
    ["user-admin-os", "林海", "ROLE-10", "海外中心管理员", "d-os-sales", "le-os", "admin.os@launch.com", "center-overseas", "CENTER_ADMIN"],
    ["user-os", "王海外", "ROLE-01", "海外合同经办人", "d-os-sales", "le-os", "os.wang@launch.com", "center-overseas", "USER"],
  ];
  for (const [id, name, roleCode, title, departmentId, legalEntityId, email, homeCenterId, accountKind] of extra) {
    const password = hashPassword(DEMO_PASSWORD);
    await prisma.user.create({
      data: { id, name, roleCode, title, departmentId, legalEntityId, email, homeCenterId, accountKind, passwordHash: password.hash, passwordSalt: password.salt },
    });
  }
  await prisma.centerAdminScope.createMany({
    data: [
      { id: "adm-south", userId: "user-admin-south", centerId: "center-south", roleWhitelist: whitelist },
      { id: "adm-os", userId: "user-admin-os", centerId: "center-overseas", roleWhitelist: whitelist },
    ],
  });
  await prisma.centerUserAccess.createMany({
    data: [
      { id: "acc-chen-south", userId: "user-chen", centerId: "center-south", scope: "READ", grantedBy: "user-super", reason: "集团法务跨中心查阅" },
      { id: "acc-chen-os", userId: "user-chen", centerId: "center-overseas", scope: "READ", grantedBy: "user-super", reason: "集团法务跨中心查阅" },
      { id: "acc-chair-south", userId: "user-chair", centerId: "center-south", scope: "SWITCH", grantedBy: "user-super", reason: "高管切换华南" },
      { id: "acc-chair-os", userId: "user-chair", centerId: "center-overseas", scope: "SWITCH", grantedBy: "user-super", reason: "高管切换海外" },
    ],
  });
  await contract({
    id: "c-south",
    contractNo: "YZ-HN-2026-0001",
    name: "华南分子公司门店维保协议",
    ownerId: "user-south",
    departmentId: "d-south-sales",
    legalEntityId: "le-south",
    centerId: "center-south",
    categoryL1: "销售",
    categoryL2: "产品与服务销售合同",
    relationType: "NEW",
    pricingMode: "FIXED",
    originalAmount: 128000,
    approvalAmount: 128000,
    amountTier: "MID_100K_500K",
    status: "PERFORMING",
    currentNode: "NODE-11",
    businessLine: "SALES",
    background: "演示夹具：华南分子公司独立台账。",
    bodyText: "甲方：广州市粤驰汽车服务有限公司\n乙方：元征科技（华南）有限公司\n门店维保服务。质保、验收、发票、违约、付款条款齐备。",
  });
  await link("c-south", "cp-yuechi");
  await contract({
    id: "c-os",
    contractNo: "YZ-OS-2026-0001",
    name: "海外事业部经销协议",
    ownerId: "user-os",
    departmentId: "d-os-sales",
    legalEntityId: "le-os",
    centerId: "center-overseas",
    categoryL1: "销售",
    categoryL2: "经销商协议",
    relationType: "NEW",
    pricingMode: "FRAMEWORK",
    estimatedCap: 860000,
    approvalAmount: 860000,
    amountTier: "GE_500K",
    status: "PERFORMING",
    currentNode: "NODE-11",
    businessLine: "SALES",
    background: "演示夹具：海外事业部独立台账。",
    bodyText: "甲方：吉利汽车有限公司\n乙方：元征国际（海外事业部）\n经销框架。质保、验收、发票、违约、付款条款齐备。",
  });
  await link("c-os", "cp-geely");
}

async function contract(data: Record<string, unknown>) {
  await prisma.contract.create({
    data: {
      legalEntityId: "le-yz",
      centerId: "center-default",
      currency: "CNY",
      roundNo: 1,
      versionNo: 1,
      routeJson: "{}",
      k1Json: "{}",
      ...(data as object),
    } as never,
  });
}

async function link(contractId: string, counterpartyId: string) {
  await prisma.contractParty.create({ data: { id: `pty-${contractId}`, contractId, counterpartyId, roleName: "甲方" } });
}

async function wipe() {
  const models = [
    "systemConfig", "session", "centerUserAccess", "centerAdminScope", "centerRoleMap", "centerOrgScope",
    "idempotencyKey", "orgSyncLog", "auditEvent", "notificationEvent", "handover", "delegation", "borrowRecord", "acceptanceRecord",
    "formalitySignal", "aiFeedback", "dispositionLog", "nonHitItem", "riskItem", "riskPackage", "approvalOpinion", "approvalTask",
    "approvalInstance", "readSession", "contractField", "clause", "contractParty", "diffItem", "counterpartyReturn", "cleanExport",
    "finalLock", "amountCheck", "printBatch", "sealRecord", "scanCheck", "archiveRecord", "performancePlan", "financeTxn", "invoice",
    "contractRelation", "performanceIssue", "riskReport", "dingtalkCard", "importItem", "importBatch", "creditSnapshot", "monitoringAlert",
    "whitelistField", "routeConfig", "matrixBinding", "ruleBacktest", "ruleCandidate", "ruleDef", "integrationConfig", "contract",
    "counterparty", "user", "department", "legalEntity", "center",
  ] as const;
  for (const model of models) {
    await (prisma[model] as { deleteMany: () => Promise<unknown> }).deleteMany();
  }
}

main().finally(() => prisma.$disconnect());
