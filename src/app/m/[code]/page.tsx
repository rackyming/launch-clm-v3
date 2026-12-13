import { forbidden, redirect } from "next/navigation";
import { moduleCodeOf } from "@/domain/menu-model";
import { ApiError } from "@/server/http";
import { assertModuleRead, loadMenu } from "@/server/menu";
import { resolvePageAuth } from "@/server/page-auth";
import { getZoom } from "@/server/ui-mode";
import { prisma } from "@/server/db";
import { ModuleDrillView } from "@/components/module-drill-view";
import { AuditDesk } from "@/views/audit-desk";
import { InitiateWizard } from "@/views/initiate-wizard";
import { Panorama } from "@/views/panorama";
import { PersonalBoard } from "@/views/personal-board";
import { ReviewDesk } from "@/views/review";
import { Decision } from "@/views/decide";
import { Compare } from "@/views/negotiate";
import { Archive, Counterparties, Detail, Efficiency, Formality, Handover, Imports, Learning, Org, Performance, Reports, RiskLedger, Routes, Rules, Seal, Search, Whitelist } from "@/views/ops";

export const dynamic = "force-dynamic";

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
  const parties = padded === "02" ? await prisma.counterparty.findMany({ take: 40, select: { id: true, name: true } }) : [];
  const body = moduleBody(padded, userId, id, query, parties);
  return (
    <>
      <ModuleDrillView userId={userId} code={padded} query={query} />
      {query.drill ? null : body}
    </>
  );
}

function moduleBody(padded: string, userId: string, id: string | undefined, query: Record<string, string | undefined>, parties: { id: string; name: string }[]) {
  if (padded === "02") return <InitiateWizard contractId={id} counterparties={parties} initialFields={[]} />;
  if (padded === "03") return <Detail userId={userId} id={id || "c-byd"} />;
  if (padded === "04") return <ReviewDesk userId={userId} id={id || "c-byd"} />;
  if (padded === "05") return <Decision userId={userId} id={id || "c-byd"} />;
  if (padded === "06") return <Phones />;
  if (padded === "07" || padded === "08") return <Compare userId={userId} id={id || "c-byd"} />;
  if (padded === "09") return <Seal userId={userId} />;
  if (padded === "10") return <Archive userId={userId} />;
  if (padded === "11") return <Performance userId={userId} id={id || "c-dealer"} />;
  if (padded === "12") return <Reports userId={userId} />;
  if (padded === "13") return <Counterparties userId={userId} />;
  if (padded === "14") return <Search userId={userId} q={query.q || ""} />;
  if (padded === "15") return <RiskLedger userId={userId} />;
  if (padded === "16") return <Efficiency userId={userId} />;
  if (padded === "17") return <Formality userId={userId} />;
  if (padded === "18") return <Rules userId={userId} />;
  if (padded === "19") return <Learning userId={userId} />;
  if (padded === "20") return <Routes userId={userId} />;
  if (padded === "21") return <Org userId={userId} />;
  if (padded === "22") return <Whitelist userId={userId} />;
  if (padded === "23") return <Imports userId={userId} />;
  if (padded === "24") return <Handover userId={userId} />;
  if (padded === "25") return <AuditDesk userId={userId} query={query} />;
  return null;
}

function Phones() {
  return (
    <div>
      <div className="mb-3">
        <div className="text-xs font-semibold text-action">M-06 钉钉 30 秒决策卡与内嵌 H5</div>
        <p className="text-sm text-slate-500">卡片只采集动作。阅读时长、逐项理由和已阅留在 H5 里完成，结论仍写回本系统。</p>
      </div>
      <div className="flex flex-wrap justify-center gap-8 rounded-2xl bg-[#e9eef4] py-8">
        <iframe title="钉钉决策卡" src="/mobile/dingtalk/card-huang" className="h-[820px] w-[390px] rounded-[36px] border-[10px] border-[#0f172a] bg-white" />
        <iframe title="内嵌 H5" src="/mobile/dingtalk/card-huang/h5" className="h-[820px] w-[390px] rounded-[36px] border-[10px] border-[#0f172a] bg-white" />
      </div>
    </div>
  );
}
