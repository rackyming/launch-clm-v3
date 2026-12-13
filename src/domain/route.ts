import { CATEGORIES } from "./catalog";
import { resolveApprovalAmount, type PricingInput } from "./amount";
import { fail, type Result } from "./errors";
import type { K1Result } from "./k1";

export interface RouteInput extends PricingInput {
  categoryL1: string;
  categoryL2: string;
  blocked?: boolean;
  blockReason?: string;
  frameworkRemaining?: number | null;
  clauseDeviatedFromFramework?: boolean;
  k1?: K1Result | null;
  qccForceCosign?: boolean;
  strategicAppendCeo?: boolean;
  splitSuspected?: boolean;
}

export interface RoutePlan {
  amount: number;
  tier: string;
  basis: string;
  line: "PROCUREMENT" | "SALES" | "TREASURY";
  nodes: string[];
  triggered: string[];
  countersignMode: "FULL" | "SIMPLE";
  countersign: string[];
  decisionLayer: string;
  extraCosign: string[];
  holdForFinance: boolean;
  markers: string[];
}

export function planRoute(input: RouteInput): Result<RoutePlan> {
  if (input.blocked) return fail("ERR-ROUTE-001", input.blockReason || "前置拦截（RT-01）");

  const cat = CATEGORIES.find((c) => c.l1 === input.categoryL1 && c.l2 === input.categoryL2);
  if (!cat) return fail("ERR-ROUTE-001", "二级分类未配置会签组合");

  const relation = input.relationType ?? "NEW";
  if (relation === "FRAMEWORK_ORDER") {
    const amount = input.originalAmount ?? 0;
    const within = input.frameworkRemaining != null && amount <= input.frameworkRemaining && !input.clauseDeviatedFromFramework;
    if (within) {
      return {
        ok: true,
        data: {
          amount,
          tier: "FRAMEWORK_ORDER",
          basis: "框架剩余额度内执行订单（RT-20）",
          line: cat.line,
          nodes: ["经办人确认", "部门经理审阅"],
          triggered: ["RT-20", "RT-02"],
          countersignMode: "FULL",
          countersign: ["部门经理"],
          decisionLayer: "不进入管理小组",
          extraCosign: [],
          holdForFinance: false,
          markers: [],
        },
      };
    }
  }

  const priced = resolveApprovalAmount(input);
  if (!priced.ok) return priced;
  const { amount, tier, basis } = priced.data;
  const triggered = ["RT-02"];
  if (basis.includes("RT-09")) triggered.push("RT-09");
  if (basis.includes("RT-10")) triggered.push("RT-10");
  if (basis.includes("RT-11")) triggered.push("RT-11");

  const holdForFinance = input.pricingMode === "NONE" && !input.financeConfirmedNoAmount;
  const markers: string[] = [];
  if (input.splitSuspected) {
    triggered.push("RT-12");
    markers.push("疑似拆分，待财务确认是否合并计档");
  }
  if (input.strategicAppendCeo || input.categoryL1 === "战略合作") {
    triggered.push("RT-14");
  }

  let countersign = [...cat.countersign];
  let countersignMode: "FULL" | "SIMPLE" = "FULL";
  const extraCosign: string[] = [];
  if (input.k1?.eligible) {
    countersignMode = "SIMPLE";
    countersign = [input.k1.owner === "FINANCE" ? "财务差异归口" : "法务差异归口"];
    triggered.push("RT-15");
  }
  if (input.qccForceCosign) {
    extraCosign.push("法务负责人（企查查强制加签）");
    triggered.push("RT-16");
  }

  const nodes: string[] = [];
  if (countersignMode === "SIMPLE") nodes.push(`简易会签（${countersign[0]}，其余知会）`);
  else nodes.push("专业会签（独立意见、全部同意）");
  nodes.push(cat.line === "SALES" ? "业务线审阅（市场总监）" : "业务线审阅（部门总监）");

  let decisionLayer = "业务线负责人终审";
  if (tier === "LT_100K") {
    triggered.push("RT-03");
    decisionLayer = cat.l2.includes("出租")
      ? "财务会签 + 部门总监终审"
      : cat.l1 === "投融资"
        ? "部门总监 + 财务总监终审"
        : cat.line === "SALES"
          ? "市场总监终审"
          : "部门总监终审";
    nodes.push(decisionLayer);
  } else if (tier === "MID_100K_500K") {
    triggered.push("RT-04", "RT-06");
    decisionLayer = groupName(cat.line);
    nodes.push(`${decisionLayer}（多数决 + 组长否决）`);
  } else {
    triggered.push("RT-05", "RT-06");
    const group = groupName(cat.line);
    const top = cat.line === "SALES" ? "董事长" : "HIMT";
    decisionLayer = `${group} → ${top}`;
    nodes.push(`${group}（多数决 + 组长否决）`, top);
    if (cat.line !== "SALES") triggered.push("RT-08");
  }
  if (triggered.includes("RT-14")) nodes.push("战略类追加 CEO / 董事长终审");
  if (extraCosign.length) nodes.push(`强制加签：${extraCosign.join("、")}`);

  return {
    ok: true,
    data: {
      amount,
      tier,
      basis,
      line: cat.line,
      nodes,
      triggered: unique(triggered),
      countersignMode,
      countersign,
      decisionLayer,
      extraCosign,
      holdForFinance,
      markers,
    },
  };
}

function groupName(line: "PROCUREMENT" | "SALES" | "TREASURY") {
  if (line === "PROCUREMENT") return "采购管理小组";
  if (line === "SALES") return "销售管理小组";
  return "资金管理小组";
}

function unique(list: string[]) {
  return [...new Set(list)];
}

export function lineOf(categoryL1: string, categoryL2: string) {
  return CATEGORIES.find((c) => c.l1 === categoryL1 && c.l2 === categoryL2)?.line ?? null;
}
