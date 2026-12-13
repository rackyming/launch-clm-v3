import { AUDIT_CATEGORIES, categoryLabel, categoryOf } from "@/domain/audit-taxonomy";
import { audit, loadActor } from "./access";
import { prisma } from "./db";
import { ApiError } from "./http";

const DAY = 86400000;

function shanghaiStart(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${ymd}T00:00:00+08:00`);
}

function canRead(actor: { roleCode: string; accountKind?: string | null }) {
  return actor.accountKind === "SUPER_ADMIN" || actor.accountKind === "CENTER_ADMIN" || actor.roleCode === "ROLE-10" || actor.roleCode === "ROLE-12";
}

export async function assertAuditReader(userId: string) {
  const actor = await loadActor(userId);
  if (!canRead(actor)) {
    await audit(actor.id, "ACCESS_DENIED", "route", "/api/v3/audit-logs", `ERR-AUTH-003 role=${actor.roleCode} module=M-25 verb=read`, { result: "BLOCKED", category: "DENIED" });
    throw new ApiError("ERR-AUTH-003", 403, "无权查询审计日志");
  }
  return actor;
}

function parseRange(from?: string, to?: string) {
  const end = to ? new Date(to) : new Date(shanghaiStart().getTime() + DAY - 1);
  const start = from ? new Date(from) : shanghaiStart();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new ApiError("ERR-AUTH-003", 422, "时间范围非法");
  if (end.getTime() - start.getTime() > 90 * DAY) throw new ApiError("ERR-AUTH-003", 422, "时间范围不得超过 90 天");
  return { start, end };
}

function seqOf(createdAt: Date, id: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(createdAt);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `AUD-${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}${get("second")}-${id.slice(-4).toUpperCase()}`;
}

type Query = {
  actorId?: string;
  from?: string;
  to?: string;
  categories?: string;
  result?: string;
  q?: string;
  page?: string;
  pageSize?: string;
  centerId?: string;
};

async function whereFor(actor: Awaited<ReturnType<typeof assertAuditReader>>, query: Query) {
  const { start, end } = parseRange(query.from, query.to);
  const and: Record<string, unknown>[] = [{ createdAt: { gte: start, lte: end } }];
  if (actor.accountKind === "CENTER_ADMIN") {
    const scopes = await prisma.centerAdminScope.findMany({ where: { userId: actor.id } });
    const ids = [...new Set([...scopes.map((scope) => scope.centerId), actor.homeCenterId].filter((id): id is string => !!id))];
    and.push({ centerId: { in: ids.length ? ids : ["__none__"] } });
  } else if (query.centerId && actor.accountKind === "SUPER_ADMIN") {
    and.push({ centerId: query.centerId });
  }
  if (query.actorId) and.push({ actorId: query.actorId });
  if (query.result) and.push({ result: query.result });
  if (query.categories) {
    const keys = query.categories.split(",").map((item) => item.trim()).filter(Boolean);
    if (keys.length) and.push({ category: { in: keys } });
  }
  if (query.q) {
    and.push({ OR: [{ detail: { contains: query.q } }, { objectId: { contains: query.q } }, { action: { contains: query.q } }, { ip: { contains: query.q } }] });
  }
  return { AND: and };
}

function present(row: { id: string; createdAt: Date; actorId: string; action: string; objectType: string; objectId: string; detail: string; category: string; result: string; actorRole: string | null; actorKind: string | null; ip: string | null }, names: Map<string, string>) {
  const category = row.category === "OTHER" ? categoryOf(row.action) : row.category;
  return {
    id: row.id,
    seq: seqOf(row.createdAt, row.id),
    createdAt: row.createdAt.toISOString(),
    actor: { id: row.actorId, name: names.get(row.actorId) || row.actorId, role: row.actorRole, kind: row.actorKind },
    category,
    categoryLabel: categoryLabel(category),
    action: row.action,
    objectType: row.objectType,
    objectId: row.objectId,
    detail: row.detail,
    ip: row.ip,
    result: row.result,
  };
}

export async function queryAuditLogs(userId: string, query: Query) {
  const actor = await assertAuditReader(userId);
  const where = await whereFor(actor, query);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
  const page = Math.max(1, Number(query.page) || 1);
  const today = shanghaiStart();
  const [total, rows, todayRows] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.auditEvent.findMany({ where: { createdAt: { gte: today } }, select: { createdAt: true, action: true, category: true, result: true } }),
  ]);
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.actorId))] } }, select: { id: true, name: true } })).map((user) => [user.id, user.name]));
  const hourly = Array.from({ length: 24 }, () => 0);
  for (const row of todayRows) {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", hourCycle: "h23" }).format(row.createdAt));
    hourly[hour] += 1;
  }
  const cat = (row: { action: string; category: string }) => (row.category === "OTHER" ? categoryOf(row.action) : row.category);
  return {
    total,
    page,
    pageSize,
    categories: AUDIT_CATEGORIES,
    stats: {
      today: todayRows.length,
      loginOk: todayRows.filter((row) => row.action === "LOGIN_OK").length,
      loginFail: todayRows.filter((row) => row.action === "LOGIN_FAILED" || row.action === "LOGIN_LOCKED").length,
      denied: todayRows.filter((row) => cat(row) === "DENIED" || row.result === "BLOCKED").length,
      permConfig: todayRows.filter((row) => cat(row) === "PERMISSION" || cat(row) === "CONFIG").length,
      hourly,
    },
    items: rows.map((row) => present(row, names)),
  };
}

export async function auditLogDetail(userId: string, id: string) {
  await assertAuditReader(userId);
  const row = await prisma.auditEvent.findUnique({ where: { id } });
  if (!row) throw new ApiError("ERR-AUTH-003", 404, "日志不存在");
  const name = (await prisma.user.findUnique({ where: { id: row.actorId }, select: { name: true } }))?.name || row.actorId;
  const before = parseJson(row.beforeJson);
  const after = parseJson(row.afterJson);
  return {
    ...present(row, new Map([[row.actorId, name]])),
    userAgent: row.userAgent,
    reason: row.reason,
    before,
    after,
    diff: diffJson(before, after),
  };
}

function parseJson(raw: string | null) {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export function diffJson(before: unknown, after: unknown) {
  const left = flatten(before);
  const right = flatten(after);
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])];
  const rows: { path: string; op: "add" | "remove" | "change"; from: string | null; to: string | null }[] = [];
  for (const key of keys) {
    if (!(key in left)) rows.push({ path: key, op: "add", from: null, to: right[key] });
    else if (!(key in right)) rows.push({ path: key, op: "remove", from: left[key], to: null });
    else if (left[key] !== right[key]) rows.push({ path: key, op: "change", from: left[key], to: right[key] });
  }
  return rows;
}

function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (value == null || typeof value !== "object") return prefix ? { [prefix]: String(value) } : {};
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object") Object.assign(out, flatten(child, path));
    else out[path] = String(child);
  }
  return out;
}

export async function exportAuditLogs(userId: string, query: Query & { format?: string }) {
  const actor = await assertAuditReader(userId);
  const since = new Date(Date.now() - 60_000);
  const recent = await prisma.auditEvent.count({ where: { actorId: actor.id, action: "audit.export", createdAt: { gte: since } } });
  if (recent >= 3) throw new ApiError("ERR-NOTIFY-002", 429, "导出过于频繁");
  const where = await whereFor(actor, query);
  const format = query.format === "xlsx" || query.format === "xls" ? "xls" : "csv";
  const cap = format === "xls" ? 50000 : 100000;
  const total = await prisma.auditEvent.count({ where });
  if (total > cap) throw new ApiError("ERR-FILE-001", 413, "请缩小范围后再导出");
  const rows = await prisma.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, take: cap });
  await audit(actor.id, "audit.export", "audit", "export", JSON.stringify({ format, total: rows.length, query }), { category: "CONFIG" });
  const header = ["seq", "createdAt", "actorId", "category", "action", "objectType", "objectId", "detail", "ip", "result"];
  const lines = rows.map((row) => [seqOf(row.createdAt, row.id), row.createdAt.toISOString(), row.actorId, row.category, row.action, row.objectType, row.objectId, row.detail, row.ip || "", row.result]);
  if (format === "csv") {
    const body = [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\n");
    return { format, filename: "audit-logs.csv", contentType: "text/csv; charset=utf-8", body: `\uFEFF${body}` };
  }
  const table = [header, ...lines].map((line) => `<tr>${line.map((cell) => `<td>${escapeHtml(String(cell))}</td>`).join("")}</tr>`).join("");
  return { format, filename: "audit-logs.xls", contentType: "application/vnd.ms-excel", body: `<html><head><meta charset="utf-8"></head><body><table>${table}</table></body></html>` };
}

function csvCell(value: unknown) {
  const text = String(value ?? "").replace(/"/g, '""');
  return `"${text}"`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] || char);
}
