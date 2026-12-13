import { forbidden, redirect } from "next/navigation";
import { moduleCodeOf } from "@/domain/menu-model";
import { ApiError } from "@/server/http";
import { assertModuleRead, loadMenu } from "@/server/menu";
import { resolvePageAuth } from "@/server/page-auth";
import { getZoom } from "@/server/ui-mode";
import { prisma } from "@/server/db";
import { myCards } from "@/server/journey";
import { ModuleDrillView } from "@/components/module-drill-view";
import { AuditDesk } from "@/views/audit-desk";
import { InitiateWizard } from "@/views/initiate-wizard";
import { Panorama } from "@/views/panorama";
import { PersonalBoard } from "@/views/personal-board";
import { ReviewDesk } from "@/views/review";
import { Decision } from "@/views/decide";
import { CleanPage, Compare } from "@/views/negotiate";
import { Archive, Counterparties, Detail, Efficiency, Formality, Handover, Imports, Learning, Org, Performance, Reports, RiskLedger, Routes, Rules, Seal, Search, Whitelist } from "@/views/ops";

export const dynamic = "force-dynamic";

const QUEUE = new Set(["03", "04", "05", "07", "08", "11"]);

export default async function ModulePage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { code } = await params;
  const query = await searchParams;
  const auth = await resolvePageAuth();
  if (!auth.userId) redirect("/login");
  const userId = auth.userId;
  const padded = code.padStart(2, "0");
  try {
    await assertModuleRead(userId, moduleCodeOf(padded), `/m/${padded}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) forbidden();
    throw error;
  }
  const menu = await loadMenu(userId);
  const view = await getZoom(userId, query.view);
  const id = query.id;
  if (padded === "01") {
    if ((query.board || menu.home) === "panorama") {
      if (!menu.panorama) forbidden();
      return <Panorama userId={userId} query={query} view={view} />;
    }
    return <PersonalBoard userId={userId} query={query} view={view} panorama={menu.panorama} />;
  }
  if (QUEUE.has(padded) && !id) {
    return <ModuleDrillView userId={userId} code={padded} query={{ ...query, drill: query.drill || "mine" }} />;
  }
  const parties = padded === "02" ? await prisma.counterparty.findMany({ take: 80, select: { id: true, name: true } }) : [];
  const reviewers = padded === "07" || padded === "08" ? await prisma.user.findMany({ where: { roleCode: "ROLE-04", active: true }, select: { id: true, name: true, title: true } }) : [];
  const body = moduleBody(padded, userId, id, query, parties, reviewers);
  return (
    <>
      <ModuleDrillView userId={userId} code={padded} query={query} />
      {query.drill ? null : body}
    </>
  );
}

function moduleBody(padded: string, userId: string, id: string | undefined, query: Record<string, string | undefined>, parties: { id: string; name: string }[], reviewers: { id: string; name: string; title: string }[]) {
  const back = query.back;
  if (padded === "02") return <InitiateWizard contractId={id} counterparties={parties} initialFields={[]} />;
  if (padded === "03" && id) return <Detail userId={userId} id={id} back={back} />;
  if (padded === "04" && id) return <ReviewDesk userId={userId} id={id} back={back} />;
  if (padded === "05" && id) return <Decision userId={userId} id={id} back={back} />;
  if (padded === "06") return <CardDesk userId={userId} cardId={id} />;
  if (padded === "07" && id) return <Compare userId={userId} id={id} back={back} reviewers={reviewers} />;
  if (padded === "08" && id) return <CleanPage userId={userId} id={id} back={back} reviewers={reviewers} />;
  if (padded === "09") return <Seal userId={userId} id={id} />;
  if (padded === "10") return <Archive userId={userId} id={id} back={back} />;
  if (padded === "11" && id) return <Performance userId={userId} id={id} back={back} />;
  if (padded === "12") return <Reports userId={userId} />;
  if (padded === "13") return <Counterparties userId={userId} focus={query.focus} />;
  if (padded === "14") return <Search userId={userId} q={query.q || ""} status={query.status || ""} tier={query.tier || ""} dept={query.dept || ""} />;
  if (padded === "15") return <RiskLedger userId={userId} focus={query.case} />;
  if (padded === "16") return <Efficiency userId={userId} />;
  if (padded === "17") return <Formality userId={userId} user={query.user} contractId={query.id} />;
  if (padded === "18") return <Rules userId={userId} status={query.status} caseId={query.case} />;
  if (padded === "19") return <Learning userId={userId} />;
  if (padded === "20") return <Routes userId={userId} />;
  if (padded === "21") return <Org userId={userId} />;
  if (padded === "22") return <Whitelist userId={userId} />;
  if (padded === "23") return <Imports userId={userId} />;
  if (padded === "24") return <Handover userId={userId} />;
  if (padded === "25") return <AuditDesk userId={userId} query={query} />;
  return null;
}

async function CardDesk({ userId, cardId }: { userId: string; cardId?: string }) {
  const cards = await myCards(userId);
  const current = cardId ? cards.find((card) => card.id === cardId) : null;
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs font-semibold text-action">M-06 我的决策卡</div>
        <h1 className="text-lg font-semibold">钉钉决策卡</h1>
        <p className="text-sm text-muted">只列出本人或授权范围内的卡片。预览只在点开某一张之后出现。</p>
      </div>
      <div className="grid gap-2">
        {cards.map((card) => (
          <a key={card.id} className="card block p-3 text-sm" href={`/m/06?id=${card.id}`}>
            <div className="font-semibold">{card.contract.name}</div>
            <div className="text-xs text-muted">{card.contract.contractNo} · {card.status}</div>
          </a>
        ))}
        {!cards.length ? <div className="card p-6 text-sm">没有分配给你的决策卡。</div> : null}
      </div>
      {current ? (
        <div className="flex flex-wrap justify-center gap-8 rounded-2xl bg-canvas py-8">
          <iframe title="钉钉决策卡" src={`/mobile/dingtalk/${current.id}`} className="h-[820px] w-[390px] rounded-[36px] border-[10px] border-ink bg-card" />
          <iframe title="内嵌 H5" src={`/mobile/dingtalk/${current.id}/h5`} className="h-[820px] w-[390px] rounded-[36px] border-[10px] border-ink bg-card" />
        </div>
      ) : null}
    </div>
  );
}
