import { categoryOf, resultOf } from "@/domain/audit-taxonomy";
import { prisma } from "./db";
import { peekCenter } from "./request-context";

export function rid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export type AuditMeta = {
  result?: "SUCCESS" | "FAILED" | "BLOCKED";
  reason?: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  ua?: string | null;
  requestId?: string | null;
  category?: string;
  actorRole?: string | null;
  actorKind?: string | null;
  centerId?: string | null;
};

function scrub(value: string) {
  return value
    .replace(/"(password|passwordHash|token|secret|authorization)"\s*:\s*"[^"]*"/gi, '"$1":"***"')
    .replace(/(password|token|secret)=([^\s&]+)/gi, "$1=***");
}

export async function audit(actorId: string, action: string, objectType: string, objectId: string, detail: string, meta?: AuditMeta) {
  const ctx = peekCenter();
  let actorRole = meta?.actorRole ?? null;
  let actorKind = meta?.actorKind ?? null;
  let centerId = meta?.centerId ?? ctx?.centerId ?? null;
  if (centerId === "__no_center__") centerId = null;
  if (actorId && actorId !== "anonymous" && (!actorRole || !actorKind || !centerId)) {
    const user = await prisma.user.findUnique({ where: { id: actorId }, select: { roleCode: true, accountKind: true, homeCenterId: true } }).catch(() => null);
    actorRole = actorRole || user?.roleCode || null;
    actorKind = actorKind || user?.accountKind || null;
    if (!centerId) centerId = user?.homeCenterId || null;
  }
  await prisma.auditEvent.create({
    data: {
      id: rid("aud"),
      actorId: actorId || "anonymous",
      action,
      objectType,
      objectId,
      detail: scrub(detail).slice(0, 2000),
      category: meta?.category || categoryOf(action),
      result: meta?.result || resultOf(action),
      actorRole,
      actorKind,
      centerId,
      ip: meta?.ip || ctx?.ip || null,
      userAgent: meta?.ua || ctx?.userAgent || null,
      reason: meta?.reason ? scrub(meta.reason).slice(0, 500) : null,
      beforeJson: meta?.before !== undefined ? scrub(JSON.stringify(meta.before)) : null,
      afterJson: meta?.after !== undefined ? scrub(JSON.stringify(meta.after)) : null,
      requestId: meta?.requestId || ctx?.requestId || null,
    },
  });
}
