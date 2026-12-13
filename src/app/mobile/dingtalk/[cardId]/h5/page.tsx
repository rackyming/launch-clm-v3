import { dingtalkSecret, signCardToken } from "@/server/dingtalk-sign";
import { MobileH5 } from "@/views/mobile-card";
import { cardById } from "@/server/queries";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function H5Page({ params }: { params: Promise<{ cardId: string }> }) {
  const { cardId } = await params;
  const card = await cardById(cardId);
  if (!card) return <div className="p-6">决策卡不存在</div>;
  const session = await prisma.readSession.findUnique({ where: { id: `read_${card.contractId}_${card.userId}` } });
  const secret = await dingtalkSecret();
  const token = secret ? signCardToken(secret, card.id, card.userId) : "";
  return (
    <MobileH5
      cardId={card.id}
      name={card.contract.name}
      initialMs={session?.elapsedMs || 0}
      requiredMs={15000}
      expanded={!!session?.contextExpanded}
      background={card.contract.background}
      risks={card.contract.risks.filter((risk) => risk.level === "HIGH").map((risk) => ({ title: `${risk.ruleCode} ${risk.title}`, detail: risk.detail }))}
      exposures={card.contract.diffs.filter((diff) => diff.status === "EXPOSURE").map((diff) => ({ title: `保留敞口 · 第 ${diff.clauseNo} 条`, detail: diff.aiComment || diff.ourText }))}
      nonHits={["RULE-01 主体与文本一致性", "RULE-19 其他非财务风险"]}
      token={token}
    />
  );
}
