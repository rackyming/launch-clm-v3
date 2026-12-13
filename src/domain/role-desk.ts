import { ACL_SUBJECTS, visibleModuleCodes, defaultAclMatrix } from "./acl-matrix";

export const DESK_FAMILIES = ["initiate", "review", "decision", "seal", "govern"] as const;
export type DeskFamily = (typeof DESK_FAMILIES)[number];

export type DeskMetricSpec = {
  key: string;
  label: string;
  hint: string;
  lens: string;
  alert?: boolean;
};

export type RoleProfile = {
  subject: string;
  family: DeskFamily;
  title: string;
  blurb: string;
  primary: { href: string; label: string };
  metrics: DeskMetricSpec[];
  readModules: string[];
};

const MATRIX = defaultAclMatrix();

function reads(subject: string) {
  if (subject === "SUPER_ADMIN" || subject === "CENTER_ADMIN") return visibleModuleCodes(MATRIX, "NONE", subject);
  return visibleModuleCodes(MATRIX, subject, "USER");
}

const INITIATE_METRICS: DeskMetricSpec[] = [
  { key: "owned", label: "我发起的在途", hint: "未结案的本人或本部门合同", lens: "owned" },
  { key: "returned", label: "退回待改", hint: "状态为已退回", lens: "returned", alert: true },
  { key: "expiring", label: "即将到期", hint: "到期日在 30 天内", lens: "expiring" },
];

const REVIEW_METRICS: DeskMetricSpec[] = [
  { key: "review", label: "待我审查/会签", hint: "分给我且未完成的审查任务", lens: "review" },
  { key: "high", label: "高危风险命中", hint: "待办合同上未关闭的高风险", lens: "high", alert: true },
  { key: "lowconf", label: "AI 低置信待复核", hint: "最低抽取置信度低于 0.60", lens: "lowconf" },
  { key: "sla", label: "个人 SLA 达标率", hint: "已办任务中未超期的比例", lens: "done" },
];

const DECISION_METRICS: DeskMetricSpec[] = [
  { key: "approve", label: "待我审批/会签", hint: "分给我且未完成的审批任务", lens: "approve" },
  { key: "overdue", label: "超期积压", hint: "停留超过阶段 SLA", lens: "overdue", alert: true },
  { key: "highamount", label: "高额合同预警", hint: "审批金额 50 万及以上", lens: "highamount", alert: true },
];

const SEAL_METRICS: DeskMetricSpec[] = [
  { key: "seal", label: "待用印", hint: "已定稿或用印中且尚无用印记录", lens: "seal" },
  { key: "archive", label: "归档逾期", hint: "归档截止已过或仍未接收", lens: "archive", alert: true },
  { key: "finance", label: "回款履约异常", hint: "收付状态异常或履约问题未关闭", lens: "finance", alert: true },
];

const GOVERN_METRICS: DeskMetricSpec[] = [
  { key: "dual", label: "规则/路由待双人复核", hint: "状态为待复核的规则与金额路由", lens: "dual" },
  { key: "perm", label: "组织权限变动", hint: "近 7 日权限矩阵与权限类审计", lens: "perm" },
  { key: "denied", label: "越权拦截", hint: "今日拒绝或阻断的审计事件", lens: "denied", alert: true },
  { key: "audit", label: "系统审计", hint: "今日写入的审计事件", lens: "audit" },
];

function profile(input: Omit<RoleProfile, "readModules">): RoleProfile {
  return { ...input, readModules: reads(input.subject) };
}

export const ROLE_PROFILES: RoleProfile[] = [
  profile({ subject: "ROLE-01", family: "initiate", title: "合同经办人", blurb: "只看我发起、被退回和即将到期的合同", primary: { href: "/m/02", label: "+ 发起合同审查" }, metrics: INITIATE_METRICS }),
  profile({ subject: "ROLE-02", family: "initiate", title: "业务线负责人", blurb: "看本部门在途、退回待改和即将到期", primary: { href: "/m/02", label: "+ 发起合同审查" }, metrics: INITIATE_METRICS }),
  profile({ subject: "ROLE-03", family: "review", title: "专业会签人", blurb: "待我会签、高危命中和低置信复核", primary: { href: "/m/04", label: "进入会签审查" }, metrics: REVIEW_METRICS }),
  profile({ subject: "ROLE-04", family: "review", title: "法务审查人", blurb: "待我法务审查、高危命中和低置信复核", primary: { href: "/m/04", label: "进入法务审查" }, metrics: REVIEW_METRICS }),
  profile({ subject: "ROLE-05", family: "decision", title: "财务审查人", blurb: "待我审批、超期积压和高额合同", primary: { href: "/m/04", label: "进入财务审查" }, metrics: DECISION_METRICS }),
  profile({ subject: "ROLE-06", family: "decision", title: "审批决策人", blurb: "待我决策、超期积压和高额合同", primary: { href: "/m/05", label: "进入审批决策" }, metrics: DECISION_METRICS }),
  profile({ subject: "ROLE-07", family: "decision", title: "签署人", blurb: "待我确认、超期积压和高额合同", primary: { href: "/m/09", label: "进入签署确认" }, metrics: DECISION_METRICS }),
  profile({ subject: "ROLE-08", family: "seal", title: "行政印章管理员", blurb: "待用印、归档逾期和履约收付异常", primary: { href: "/m/09", label: "进入用印核验" }, metrics: SEAL_METRICS }),
  profile({ subject: "ROLE-09", family: "seal", title: "档案台账管理员", blurb: "待归档、逾期原件和回款履约异常", primary: { href: "/m/10", label: "进入归档台账" }, metrics: SEAL_METRICS }),
  profile({ subject: "ROLE-10", family: "decision", title: "审计监管人员", blurb: "待审积压、超期合同和高额预警", primary: { href: "/m/16", label: "查看经营效率" }, metrics: DECISION_METRICS }),
  profile({ subject: "ROLE-11", family: "govern", title: "业务配置管理员", blurb: "规则路由双人复核、权限变动和审计", primary: { href: "/m/18", label: "进入规则复核" }, metrics: GOVERN_METRICS }),
  profile({ subject: "ROLE-12", family: "govern", title: "IT 运维与安全管理员", blurb: "越权拦截、权限变动和系统审计", primary: { href: "/m/25", label: "进入运维审计" }, metrics: GOVERN_METRICS }),
  profile({ subject: "SUPER_ADMIN", family: "govern", title: "超级管理员", blurb: "全库规则复核、权限变动和审计拦截", primary: { href: "/m/21", label: "进入组织权限" }, metrics: GOVERN_METRICS }),
  profile({ subject: "CENTER_ADMIN", family: "govern", title: "中心管理员", blurb: "本中心权限变动、越权拦截和审计", primary: { href: "/m/21", label: "进入中心权限" }, metrics: GOVERN_METRICS }),
];

export function deskSubject(roleCode: string, accountKind: string | null | undefined) {
  if (accountKind === "SUPER_ADMIN" || accountKind === "CENTER_ADMIN") return accountKind;
  return roleCode;
}

export function deskProfile(subject: string) {
  return ROLE_PROFILES.find((item) => item.subject === subject) || {
    subject,
    family: "govern" as const,
    title: subject || "未命名角色",
    blurb: "当前身份没有专属指标，数字仍来自业务表",
    primary: { href: "/m/01", label: "返回工作台" },
    metrics: GOVERN_METRICS,
    readModules: [] as string[],
  };
}

export function primaryModule(href: string) {
  const code = href.match(/\/m\/(\d+)/)?.[1];
  return code ? `M-${code}` : "";
}

export function subjectsCoverAcl() {
  return [...ACL_SUBJECTS].every((subject) => ROLE_PROFILES.some((item) => item.subject === subject));
}

export const LENS_LABEL: Record<string, string> = {
  owned: "我发起的在途",
  returned: "退回待改",
  expiring: "即将到期",
  review: "待我审查/会签",
  high: "高危风险",
  lowconf: "低置信待复核",
  done: "已办 SLA",
  approve: "待我审批/会签",
  overdue: "超期积压",
  highamount: "高额合同",
  seal: "待用印",
  archive: "归档逾期",
  finance: "回款履约异常",
  dual: "待双人复核",
  perm: "组织权限变动",
  denied: "越权拦截",
  audit: "系统审计",
};
