import { PrismaClient, type PrismaClient as PrismaClientType } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClientType };

function createClient() {
  const base = new PrismaClient();
  return base.$extends({
    query: {
      auditEvent: {
        async $allOperations({ operation, args, query }) {
          if (operation === "update" || operation === "updateMany" || operation === "delete" || operation === "deleteMany" || operation === "upsert") {
            throw new Error("AuditEvent is append-only");
          }
          return query(args);
        },
      },
    },
  });
}

export const prisma = (globalForPrisma.prisma ?? createClient()) as unknown as PrismaClientType;

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
