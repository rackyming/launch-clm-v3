import Link from "next/link";
import { FieldConfirm } from "@/components/client";
import { tierTone, yuan } from "@/components/ui";
import { routePreview } from "@/server/engine";
import { contractDetail } from "@/server/queries";
import { prisma } from "@/server/db";

export async function Initiate({ userId, id = "c-weichai" }: { userId: string; id?: string }) {
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  let preview: Awaited<ReturnType<typeof routePreview>> | null = null;
  let previewError = "";
  try {
    preview = await routePreview(userId, id);
  } catch (error) {
    previewError = error instanceof Error ? error.message : "路由未生成";
  }
  const snap = await prisma.creditSnapshot.findFirst({ where: { contractId: id }, orderBy: { createdAt: "desc" } });
  const parent = contract.parentContractId ? await prisma.contract.findUnique({ where: { id: contract.parentContractId } }) : null;
  return (
    <div>
      <div className="mb-3 flex items-start justify-between">
        <div>
          <div className="text-xs font-semibold text-action">M-02 合同智能发起向导</div>
          <h1 className="text-lg font-semibold text-navy">{contract.name}</h1>
          <p className="text-xs text-slate-500">
            {parent ? `关联原案：续签 · ${parent.contractNo} ${parent.name}（已设为改编基准版）` : contract.contractNo}
            {" · "}{contract.contractNo}
          </p>
        </div>
        <div className="flex gap-2">
          <Link className="btn btn-ghost" href={`/m/03?id=${id}`}>合同详情</Link>
          <Link className="btn btn-primary" href={`/m/20`}>校验与路由</Link>
        </div>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-3">
        {["使用模板起草", "基于历史合同改编", "上传对方文本"].map((title, index) => (
          <div key={title} className={`card px-4 py-3 text-sm ${index === 1 ? "ring-2 ring-action" : "opacity-70"}`}>
            <div className="text-xs text-slate-400">0{index + 1}</div>
            <div className="font-semibold">{title}</div>
            <div className="text-xs text-slate-500">{index === 0 ? "我方标准模板，锁字不可改" : index === 1 ? "已定稿 / 已设为改编基准版" : "Word / PDF / 扫描件，全文扫描"}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1.1fr_1fr_300px] gap-3">
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">合同原文预览 · v{contract.versionNo}</h2>
          <pre className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{contract.bodyText}</pre>
        </section>
        <section className="card p-4">
          <FieldConfirm contractId={id} fields={contract.fields.map((field) => ({ ...field, confidence: field.confidence }))} />
        </section>
        <div className="space-y-3">
          <section className="card p-4 text-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">企查查 · 签约前查询</h2>
              <span className={`tag ${snap?.highRisk ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700"}`}>{snap?.highRisk ? "高风险" : "无高风险"}</span>
            </div>
            <div>工商状态 {snap?.status || "未查询"}</div>
            <div>失信被执行 {snap?.dishonest ?? "—"} · 经营异常 {snap?.abnormal ?? "—"}</div>
            <p className="mt-2 text-xs text-slate-500">{snap?.summary || "提交前自动查询。失败进入补查队列，不阻断起草。"}</p>
          </section>
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">路由预判</h2>
            {preview ? (
              <div className="space-y-1 text-xs leading-5">
                <div>计价金额 <b>{yuan(preview.plan.amount)}</b> · {preview.plan.basis}</div>
                <div>金额档 <span className={`tag ${tierTone(preview.plan.tier)}`}>{preview.tierLabel || preview.plan.tier}</span></div>
                <div>决策层 {preview.plan.decisionLayer}</div>
                <div>会签 {preview.plan.countersignMode === "SIMPLE" ? "简易通道，缩短会签、保留决策层" : "完整专业会签"}</div>
                <div>触发 {preview.plan.triggered.join(" · ")}</div>
                <ol className="mt-2 list-decimal pl-4">{preview.plan.nodes.map((node) => <li key={node}>{node}</li>)}</ol>
                {!preview.k1.eligible ? <div className="text-amber-700">K1 未满足：{preview.k1.failed.join("；")}</div> : <div className="text-emerald-700">K1 四条件满足，豁免开关已开启。</div>}
              </div>
            ) : <div className="text-xs text-red-600">{previewError}</div>}
          </section>
        </div>
      </div>
    </div>
  );
}

export function Denied({ access }: { access?: string }) {
  if (access === "SCOPE") return <div className="card p-8 text-sm text-slate-600">403 ERR-SCOPE-001 数据范围越权。该合同不属于当前中心，访问已拒绝并写入审计。</div>;
  return <div className="card p-8 text-sm text-slate-600">{access === "REDACTED" || access === "META" ? "当前角色无正文与金额读取权。IT 运维与配置管理员默认不能查看合同正文、附件和金额。" : "无权查看该合同，已写审计。"}</div>;
}
