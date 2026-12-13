import { dingtalkSecret, signCardToken } from "@/server/dingtalk-sign";
import { MobileCard } from "@/views/mobile-card";
import { cardById } from "@/server/queries";
import { TIER_LABEL } from "@/domain/catalog";

export const dynamic = "force-dynamic";

export default async function CardPage({ params }: { params: Promise<{ cardId: string }> }) {
  const { cardId } = await params;
  const card = await cardById(cardId);
  if (!card) return <div className="p-6">决策卡不存在</div>;
  const votes = card.contract.instances.flatMap((instance) => instance.tasks).filter((task) => task.kind === "VOTE" && task.nodeCode === "NODE-05");
  const secret = await dingtalkSecret();
  const token = secret ? signCardToken(secret, card.id, card.userId) : "";
  return (
    <MobileCard
      cardId={card.id}
      name={card.contract.name}
      party={card.contract.parties[0]?.counterparty.name || ""}
      amount={`¥${Math.round(card.contract.approvalAmount || 0).toLocaleString("zh-CN")}`}
      tier={TIER_LABEL[card.contract.amountTier as keyof typeof TIER_LABEL] || card.contract.amountTier || ""}
      summary={card.contract.instances[0]?.summary || "有条件可签"}
      high={card.contract.risks.filter((risk) => risk.level === "HIGH").length}
      exposure={card.contract.diffs.filter((diff) => diff.status === "EXPOSURE").length}
      agreed={votes.filter((task) => task.status === "DONE").length}
      total={votes.length}
      urgent={card.contract.urgent}
      token={token}
    />
  );
}
