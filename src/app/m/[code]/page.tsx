import { redirect } from "next/navigation";
import { resolvePageAuth } from "@/server/page-auth";
import { Workbench } from "@/views/workbench";
import { Initiate } from "@/views/initiate";
import { ReviewDesk } from "@/views/review";
import { Decision } from "@/views/decide";
import { Compare } from "@/views/negotiate";
import { Archive, Counterparties, Detail, Efficiency, Formality, Handover, Imports, Learning, Ops, Org, Performance, Reports, RiskLedger, Routes, Rules, Seal, Search, Whitelist } from "@/views/ops";

export const dynamic = "force-dynamic";

export default async function ModulePage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ id?: string; q?: string }> }) {
  const { code } = await params;
  const query = await searchParams;
  const auth = await resolvePageAuth();
  if (!auth.userId) redirect("/login");
  const userId = auth.userId;
  const id = query.id;
  if (code === "01") return <Workbench userId={userId} />;
  if (code === "02") return <Initiate userId={userId} id={id || "c-weichai"} />;
  if (code === "03") return <Detail userId={userId} id={id || "c-byd"} />;
  if (code === "04") return <ReviewDesk userId={userId} id={id || "c-byd"} />;
  if (code === "05") return <Decision userId={userId} id={id || "c-byd"} />;
  if (code === "06") return <Phones />;
  if (code === "07" || code === "08") return <Compare userId={userId} id={id || "c-byd"} />;
  if (code === "09") return <Seal userId={userId} />;
  if (code === "10") return <Archive userId={userId} />;
  if (code === "11") return <Performance userId={userId} id={id || "c-dealer"} />;
  if (code === "12") return <Reports userId={userId} />;
  if (code === "13") return <Counterparties userId={userId} />;
  if (code === "14") return <Search userId={userId} q={query.q || ""} />;
  if (code === "15") return <RiskLedger userId={userId} />;
  if (code === "16") return <Efficiency userId={userId} />;
  if (code === "17") return <Formality userId={userId} />;
  if (code === "18") return <Rules userId={userId} />;
  if (code === "19") return <Learning userId={userId} />;
  if (code === "20") return <Routes userId={userId} />;
  if (code === "21") return <Org userId={userId} />;
  if (code === "22") return <Whitelist userId={userId} />;
  if (code === "23") return <Imports userId={userId} />;
  if (code === "24") return <Handover userId={userId} />;
  if (code === "25") return <Ops userId={userId} />;
  return <Workbench userId={userId} />;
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
