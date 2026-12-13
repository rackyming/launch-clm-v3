import { buildSixDomains, isFalsePositiveFeedback, shanghaiStart, type DomainFacts, type DomainRow } from "@/domain/six-domains";
import { prisma } from "./db";

const TERMINAL_CANDIDATE = ["MERGED", "REJECTED", "CLOSED", "ARCHIVED"];

export async function loadSideFacts(input: {
  contractIds: string[];
  riskIds: string[];
  now: Date;
  centerIds: string[];
  auditAll: boolean;
  scopeAll: boolean;
}) {
  const ids = input.contractIds.length ? input.contractIds : ["__none__"];
  const riskIds = input.riskIds.length ? input.riskIds : ["__none__"];
  const centers = input.centerIds.length ? input.centerIds : ["__none__"];
  const start = shanghaiStart(input.now);
  const auditScope = input.auditAll ? {} : { centerId: { in: centers } };
  const [opinions, packages, nonHits, feedbacks, candidates, scopes, auditToday, deniedToday, locks] = await Promise.all([
    prisma.approvalOpinion.findMany({
      where: { instance: { contractId: { in: ids } } },
      select: { instance: { select: { contractId: true } } },
    }),
    prisma.riskPackage.count({ where: { contractId: { in: ids } } }),
    prisma.nonHitItem.count({ where: { package: { contractId: { in: ids } } } }),
    prisma.aiFeedback.findMany({ where: { riskItemId: { in: riskIds } }, select: { type: true, fpReason: true } }),
    prisma.ruleCandidate.count({ where: { status: { notIn: TERMINAL_CANDIDATE } } }),
    prisma.centerOrgScope.count({ where: input.scopeAll ? {} : { centerId: { in: centers } } }),
    prisma.auditEvent.count({ where: { createdAt: { gte: start }, ...auditScope } }),
    prisma.auditEvent.count({
      where: {
        createdAt: { gte: start },
        ...auditScope,
        OR: [{ category: "DENIED" }, { result: "BLOCKED" }, { action: "ACCESS_DENIED" }],
      },
    }),
    prisma.finalLock.count({ where: { contractId: { in: ids }, valid: true } }),
  ]);
  return { opinions, packages, nonHits, feedbacks, candidates, scopes, auditToday, deniedToday, locks };
}

export function factsFromRows(
  rows: DomainRow[],
  fields: { confidence: number }[],
  now: Date,
  side: Awaited<ReturnType<typeof loadSideFacts>>,
): DomainFacts {
  const stageOf = new Map(rows.map((row) => [row.contractId, row.stage]));
  const opinionsByStage: Record<string, number> = {};
  for (const opinion of side.opinions) {
    const stage = stageOf.get(opinion.instance.contractId) || "draft";
    opinionsByStage[stage] = (opinionsByStage[stage] || 0) + 1;
  }
  const falsePositives = side.feedbacks.filter((item) => isFalsePositiveFeedback(item)).length;
  return {
    now,
    rows,
    fields,
    opinionsByStage,
    packages: side.packages,
    nonHits: side.nonHits,
    feedbackTotal: side.feedbacks.length,
    falsePositives,
    candidates: side.candidates,
    orgScopes: side.scopes,
    auditToday: side.auditToday,
    deniedToday: side.deniedToday,
    finalLocks: side.locks,
  };
}

export function domainsFromFacts(facts: DomainFacts) {
  return buildSixDomains(facts);
}
