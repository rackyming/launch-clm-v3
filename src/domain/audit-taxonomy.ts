export const AUDIT_CATEGORIES = [
  { key: "LOGIN", label: "登录" },
  { key: "LOGOUT", label: "登出" },
  { key: "PASSWORD", label: "改密" },
  { key: "CONTRACT", label: "合同流转" },
  { key: "APPROVAL", label: "审批" },
  { key: "PERMISSION", label: "权限变更" },
  { key: "CONFIG", label: "配置修改" },
  { key: "DENIED", label: "越权拦截" },
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number]["key"] | "OTHER";

const LOGIN = new Set(["LOGIN_OK", "LOGIN_FAILED", "LOGIN_LOCKED", "LOGIN_DENIED_CENTER", "CENTER_SWITCH"]);
const LOGOUT = new Set(["LOGOUT"]);
const PASSWORD = new Set(["PASSWORD_CHANGE", "CENTER_PASSWORD_RESET"]);
const PERMISSION = new Set(["acl.matrix", "CENTER_ROLE_ASSIGN", "CENTER_USER_CREATE", "CENTER_USER_ENABLE", "CENTER_USER_DISABLE", "CENTER_GRANT", "CENTER_GRANT_REVOKE"]);
const CONFIG = new Set(["config.save", "SYSTEM_CONFIG_UPDATE", "org.deptMode", "rule.review", "rule.publish", "import.create", "import.baseline", "import.rollback", "CENTER_CREATE", "CENTER_UPDATE", "CENTER_DELETE", "CENTER_DEACTIVATE"]);
const DENIED = new Set(["ACCESS_DENIED", "CENTER_ADMIN_DENIED", "CENTER_SCOPE_DENIED", "CENTER_READ_ONLY", "CENTER_SWITCH_DENIED", "SYSTEM_CONFIG_DENIED", "DINGTALK_CALLBACK_DENIED"]);
const APPROVAL = new Set(["approval.vote", "approval.urge"]);

const CONTRACT_PREFIX = ["contract.", "export.", "return.", "ocr.", "seal.", "archive.", "plan.", "finance.", "risk.", "package.", "diff.", "handover", "qcc.", "alert."];

export function categoryOf(action: string): AuditCategory {
  if (LOGIN.has(action)) return "LOGIN";
  if (LOGOUT.has(action)) return "LOGOUT";
  if (PASSWORD.has(action)) return "PASSWORD";
  if (PERMISSION.has(action)) return "PERMISSION";
  if (CONFIG.has(action) || action.startsWith("import.") || action.startsWith("rule.") || action.startsWith("CENTER_")) {
    if (DENIED.has(action) || PERMISSION.has(action)) return categoryOfExact(action);
    if (action.startsWith("CENTER_USER") || action.startsWith("CENTER_ROLE") || action.startsWith("CENTER_GRANT")) return "PERMISSION";
    return "CONFIG";
  }
  if (DENIED.has(action)) return "DENIED";
  if (APPROVAL.has(action)) return "APPROVAL";
  if (CONTRACT_PREFIX.some((prefix) => action.startsWith(prefix)) || action === "handover") return "CONTRACT";
  if (action.includes("拒绝") || action.includes("拦截")) return "DENIED";
  if (action.includes("同意") || action.includes("退回") || action.includes("审批")) return "APPROVAL";
  return "OTHER";
}

function categoryOfExact(action: string): AuditCategory {
  if (DENIED.has(action)) return "DENIED";
  if (PERMISSION.has(action)) return "PERMISSION";
  return "CONFIG";
}

export function resultOf(action: string): "SUCCESS" | "FAILED" | "BLOCKED" {
  if (DENIED.has(action) || action.endsWith("_DENIED") || action.includes("DENIED")) return "BLOCKED";
  if (action === "LOGIN_FAILED" || action === "LOGIN_LOCKED") return "FAILED";
  if (action.endsWith(".submit") ) return "SUCCESS";
  return "SUCCESS";
}

export function categoryLabel(key: string) {
  return AUDIT_CATEGORIES.find((item) => item.key === key)?.label || "其他";
}
