import { prisma } from "./db";

export function rid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export async function audit(actorId: string, action: string, objectType: string, objectId: string, detail: string) {
  await prisma.auditEvent.create({
    data: { id: rid("aud"), actorId, action, objectType, objectId, detail },
  });
}
