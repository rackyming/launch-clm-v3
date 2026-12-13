import { ROLES } from "./catalog";

export const APP_MODULES: { code: string; name: string }[] = [
  ["M-01", "工作台与待办"],
  ["M-02", "合同智能发起"],
  ["M-03", "合同详情"],
  ["M-04", "审查处置"],
  ["M-05", "审批决策"],
  ["M-06", "钉钉决策卡"],
  ["M-07", "回传比对"],
  ["M-08", "对外清洁版"],
  ["M-09", "用印核验"],
  ["M-10", "回传归档"],
  ["M-11", "履约收付"],
  ["M-12", "风险报告"],
  ["M-13", "相对方资信"],
  ["M-14", "台账检索借阅"],
  ["M-15", "风险台账"],
  ["M-16", "经营效率"],
  ["M-17", "形式化监控"],
  ["M-18", "规则库"],
  ["M-19", "规则学习"],
  ["M-20", "路由配置"],
  ["M-21", "组织权限"],
  ["M-22", "白名单字典"],
  ["M-23", "历史导入"],
  ["M-24", "人员交接"],
  ["M-25", "运维监控"],
].map(([code, name]) => ({ code, name }));

export const ACL_VERBS = [
  { key: "read", label: "读" },
  { key: "write", label: "写" },
  { key: "review", label: "审" },
  { key: "approve", label: "批" },
  { key: "config", label: "配" },
] as const;

export type Verb = (typeof ACL_VERBS)[number]["key"];
export type AclCell = Record<Verb, boolean>;
export type AclMatrix = Record<string, Record<string, AclCell>>;

export const DEPT_ROLE_CODES = ["ROLE-01", "ROLE-02", "ROLE-03"] as const;

export const PUBLIC_ROLE_GROUPS: { id: string; name: string; roles: string[]; blurb: string }[] = [
  { id: "legal", name: "法务审查", roles: ["ROLE-04"], blurb: "独立审查意见。提交前其他会签人看不到这段意见。" },
  { id: "finance", name: "财务审查", roles: ["ROLE-05"], blurb: "看金额、税票和结算口径是否说得通。" },
  { id: "decision", name: "审批决策", roles: ["ROLE-06"], blurb: "管理小组多数决。组长可以一票否决，超时只催办。" },
  { id: "sign", name: "授权签署", roles: ["ROLE-07"], blurb: "定稿之后的签署，不代替审查意见。" },
  { id: "seal", name: "印章管理", roles: ["ROLE-08"], blurb: "核验用印。经办人不能核验自己发起的合同。" },
  { id: "archive", name: "档案台账", roles: ["ROLE-09"], blurb: "归档、借阅和原件核销。" },
];

export const GOVERNANCE_ROLE_CODES = ["ROLE-10", "ROLE-11", "ROLE-12"] as const;

type GrantLists = Partial<Record<Verb, string[]>>;

const ACCOUNT_GRANTS: Record<string, GrantLists> = {
  SUPER_ADMIN: {
    read: ["*"],
    write: ["M-20", "M-21", "M-22", "M-23", "M-24", "M-25"],
    config: ["M-18", "M-19", "M-20", "M-21", "M-22", "M-23", "M-24", "M-25"],
  },
  CENTER_ADMIN: {
    read: ["M-01", "M-16", "M-21", "M-25"],
    write: ["M-21"],
    config: ["M-21"],
  },
};

export const ACL_SUBJECTS = [...ROLES.map((role) => role.code), "SUPER_ADMIN", "CENTER_ADMIN"] as const;

const ROLE_GRANTS: Record<string, GrantLists> = {
  "ROLE-01": {
    read: ["M-01", "M-02", "M-03", "M-07", "M-08", "M-11", "M-12", "M-13", "M-14"],
    write: ["M-02", "M-07", "M-08", "M-11", "M-12", "M-13"],
  },
  "ROLE-02": {
    read: ["M-01", "M-02", "M-03", "M-04", "M-11", "M-12", "M-13", "M-14", "M-16"],
    write: ["M-02", "M-12", "M-13"],
    review: ["M-03", "M-04"],
  },
  "ROLE-03": {
    read: ["M-01", "M-03", "M-04", "M-14"],
    review: ["M-04"],
  },
  "ROLE-04": {
    read: ["M-01", "M-03", "M-04", "M-13", "M-14", "M-15", "M-18"],
    write: ["M-13", "M-15"],
    review: ["M-03", "M-04", "M-13", "M-18"],
  },
  "ROLE-05": {
    read: ["M-01", "M-03", "M-04", "M-11", "M-13", "M-14", "M-15", "M-16"],
    write: ["M-13"],
    review: ["M-03", "M-04", "M-11"],
  },
  "ROLE-06": {
    read: ["M-01", "M-03", "M-05", "M-06", "M-14", "M-15", "M-16"],
    review: ["M-05"],
    approve: ["M-05", "M-06"],
  },
  "ROLE-07": {
    read: ["M-01", "M-03", "M-09"],
    approve: ["M-09"],
  },
  "ROLE-08": {
    read: ["M-01", "M-03", "M-09", "M-10"],
    write: ["M-09", "M-10"],
  },
  "ROLE-09": {
    read: ["M-01", "M-03", "M-10", "M-14"],
    write: ["M-10", "M-14"],
  },
  "ROLE-10": {
    read: ["*"],
    review: ["M-13"],
  },
  "ROLE-11": {
    read: ["M-01", "M-14", "M-16", "M-17", "M-18", "M-19", "M-20", "M-21", "M-22", "M-23", "M-24", "M-25"],
    write: ["M-20", "M-22", "M-23", "M-24"],
    config: ["M-18", "M-19", "M-20", "M-21", "M-22", "M-23", "M-24"],
  },
  "ROLE-12": {
    read: ["M-01", "M-21", "M-25"],
    write: ["M-25"],
    config: ["M-25"],
  },
};

/** ROLE-11 / ROLE-12 must not be given review or approval, even by a config administrator. */
export function cellLocked(roleCode: string, verb: Verb) {
  return (roleCode === "ROLE-11" || roleCode === "ROLE-12") && (verb === "review" || verb === "approve");
}

function allows(list: string[] | undefined, code: string) {
  return !!list && (list.includes("*") || list.includes(code));
}

function grantsFor(subject: string) {
  return ACCOUNT_GRANTS[subject] || ROLE_GRANTS[subject] || {};
}

export function defaultAclMatrix(): AclMatrix {
  const matrix: AclMatrix = {};
  for (const subject of ACL_SUBJECTS) {
    const grant = grantsFor(subject);
    matrix[subject] = {};
    for (const mod of APP_MODULES) {
      const cell: AclCell = {
        read: allows(grant.read, mod.code),
        write: allows(grant.write, mod.code),
        review: allows(grant.review, mod.code),
        approve: allows(grant.approve, mod.code),
        config: allows(grant.config, mod.code),
      };
      if (cellLocked(subject, "review")) cell.review = false;
      if (cellLocked(subject, "approve")) cell.approve = false;
      matrix[subject][mod.code] = cell;
    }
  }
  return matrix;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function sanitizeAclMatrix(input: unknown): AclMatrix {
  const matrix = defaultAclMatrix();
  if (!isRecord(input)) return matrix;
  for (const subject of ACL_SUBJECTS) {
    const roleInput = input[subject];
    if (!isRecord(roleInput)) continue;
    for (const mod of APP_MODULES) {
      const cellInput = roleInput[mod.code];
      const cell = { ...matrix[subject][mod.code] };
      if (isRecord(cellInput)) {
        for (const verb of ACL_VERBS) {
          const value = cellInput[verb.key];
          if (typeof value === "boolean" && !cellLocked(subject, verb.key)) cell[verb.key] = value;
        }
      }
      for (const verb of ACL_VERBS) {
        if (cellLocked(subject, verb.key)) cell[verb.key] = false;
      }
      matrix[subject][mod.code] = cell;
    }
  }
  return matrix;
}

const EMPTY_CELL: AclCell = { read: false, write: false, review: false, approve: false, config: false };

export function effectiveCell(matrix: AclMatrix, roleCode: string, accountKind: string | null | undefined, moduleCode: string): AclCell {
  const role = roleCode && roleCode !== "NONE" ? matrix[roleCode]?.[moduleCode] : undefined;
  const kind = accountKind && accountKind !== "USER" ? matrix[accountKind]?.[moduleCode] : undefined;
  const left = role || EMPTY_CELL;
  const right = kind || EMPTY_CELL;
  return {
    read: left.read || right.read,
    write: left.write || right.write,
    review: left.review || right.review,
    approve: left.approve || right.approve,
    config: left.config || right.config,
  };
}

export function visibleModuleCodes(matrix: AclMatrix, roleCode: string, accountKind: string | null | undefined) {
  return APP_MODULES.filter((mod) => effectiveCell(matrix, roleCode, accountKind, mod.code).read).map((mod) => mod.code);
}

export function readAclMatrix(raw: string | null | undefined): AclMatrix {
  if (!raw) return defaultAclMatrix();
  try {
    return sanitizeAclMatrix(JSON.parse(raw));
  } catch {
    return defaultAclMatrix();
  }
}

export function parseDeptModes(raw: string | null | undefined): Record<string, "oa" | "manual"> {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!isRecord(value)) return {};
    const modes: Record<string, "oa" | "manual"> = {};
    for (const [key, mode] of Object.entries(value)) {
      if (mode === "oa" || mode === "manual") modes[key] = mode;
    }
    return modes;
  } catch {
    return {};
  }
}
