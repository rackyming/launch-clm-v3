import { rid } from "./audit";
import { prisma } from "./db";

export async function recordIntegration(input: { provider: string; operation: string; ok: boolean; degraded?: boolean; latencyMs: number; detail?: string }) {
  try {
    await prisma.integrationCall.create({
      data: {
        id: rid("ic"),
        provider: input.provider,
        operation: input.operation,
        ok: input.ok,
        degraded: !!input.degraded,
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
        detail: input.detail?.slice(0, 240) || null,
      },
    });
  } catch {
    // Health logging must not break the business call when the table is absent.
  }
}
