import { JsonForm } from "@/components/client";
import { DrillHeader } from "@/components/drill-header";
import { contractDetail } from "@/server/queries";
import { Denied } from "./initiate";

const tone: Record<string, string> = { HIGH: "border-danger-line", MID: "border-warn-line", LOW: "border-ok-line" };

export async function Compare({ userId, id, back, reviewers = [] }: { userId: string; id: string; back?: string; reviewers?: { id: string; name: string; title: string }[] }) {
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const exp = contract.exports[0];
  return (
    <div className="space-y-3">
      <div>
        <DrillHeader eyebrow="M-07 回传比对" title={contract.name} back={back || "/m/07"} />
        <p className="text-xs text-slate-500">{contract.contractNo} · 清洁版剔除修订、批注、风险意见与元数据。未关闭敞口进入终审。</p>
      </div>
      {exp ? (
        <section className="card p-4 text-sm">
          <div className="font-semibold">回传登记 · {exp.fileName}</div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            {(JSON.parse(exp.checklistJson) as { label: string; pass: boolean }[]).map((item) => (
              <div key={item.label} className={item.pass ? "text-emerald-700" : "text-red-600"}>{item.pass ? "通过" : "未通过"} · {item.label}</div>
            ))}
          </div>
        </section>
      ) : (
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">一键清洁导出</h2>
          <JsonForm url={`/api/v3/contracts/${id}/clean-export`} submitLabel="导出并提交法务复核" fields={[{ name: "reviewerId", label: "法务复核人", options: reviewers.map((person) => ({ value: person.id, label: `${person.name} · ${person.title}` })) }]} />
        </section>
      )}
      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">登记对方回传</h2>
        <JsonForm url={`/api/v3/contracts/${id}/counterparty-returns`} submitLabel="登记对方回传" fields={[{ name: "fileName", label: "文件名", placeholder: "对方回传.docx" }, { name: "theirText", label: "回传正文", placeholder: "粘贴对方条款" }]} />
      </section>
      <div className="grid grid-cols-[280px_1fr_1fr] gap-3">
        <section className="card p-3 text-sm">
          <h2 className="mb-2 font-semibold">差异清单</h2>
          {contract.diffs.map((diff) => (
            <div key={diff.id} className="mb-2 rounded-lg border border-slate-100 p-2 text-xs">
              <div className="font-semibold">第 {diff.clauseNo} 条 · {diff.changeType === "MODIFY" ? "修改" : diff.changeType === "DELETE" ? "删除" : "新增"}</div>
              <div className={diff.riskLevel === "HIGH" ? "text-danger" : "text-warn"}>{diff.riskLevel === "HIGH" ? "! 高" : diff.riskLevel === "MID" ? "中" : "低"} · {diff.status}</div>
            </div>
          ))}
        </section>
        <Pane title="我方外发" rows={contract.diffs.map((diff) => ({ id: diff.id, no: diff.clauseNo, text: diff.ourText || "（我方无此条）", level: diff.riskLevel }))} />
        <Pane title="对方回传" rows={contract.diffs.map((diff) => ({ id: diff.id, no: diff.clauseNo, text: diff.theirText || "（对方已删除本条）", level: diff.riskLevel }))} />
      </div>
      <section className="card p-4 text-sm">
        <h2 className="mb-2 font-semibold">AI 研判与处置</h2>
        {contract.diffs.filter((diff) => diff.status === "PENDING" || diff.status === "EXPOSURE").map((diff) => (
          <div key={diff.id} className="mb-3 border-t border-slate-100 pt-2">
            <div className="text-xs text-slate-500">第 {diff.clauseNo} 条 · {diff.aiComment}</div>
            <div className="mt-2">
              <JsonForm
                url={`/api/v3/contracts/${id}/counterparty-returns/x/decide`}
                submitLabel="保存处置"
                fields={[
                  { name: "diffId", label: "差异", options: [{ value: diff.id, label: `第 ${diff.clauseNo} 条` }] },
                  { name: "decision", label: "结论", options: [{ value: "ACCEPTED", label: "接受" }, { value: "REJECTED", label: "拒绝" }, { value: "EXPOSURE", label: "保留敞口" }] },
                  { name: "reason", label: "理由", placeholder: "必填，将进入终审敞口摘要" },
                ]}
              />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

function Pane({ title, rows }: { title: string; rows: { id: string; no: string; text: string; level: string }[] }) {
  return (
    <section className="card p-3">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {rows.map((row) => (
        <div key={row.id} className={`mb-2 rounded-lg border p-2 text-sm ${tone[row.level] || ""}`}>
          <div className="text-xs font-semibold">第 {row.no} 条</div>
          {row.text}
        </div>
      ))}
    </section>
  );
}

export async function CleanPage({ userId, id, back, reviewers = [] }: { userId: string; id: string; back?: string; reviewers?: { id: string; name: string; title: string }[] }) {
  const detail = await contractDetail(userId, id);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  return (
    <div className="space-y-3">
      <DrillHeader eyebrow="M-08 对外清洁版" title={contract.name} back={back || "/m/08"} meta={contract.contractNo} />
      <section className="card p-4 text-sm">
        <h2 className="mb-2 font-semibold">清洁版记录</h2>
        {contract.exports.map((row) => (
          <div key={row.id} className="border-t border-line py-2">
            <div>{row.fileName} · v{row.versionNo} · {row.status}</div>
            <div className="text-xs text-muted">复核 {reviewers.find((person) => person.id === row.reviewerId)?.name || "待指定"}</div>
          </div>
        ))}
        {!contract.exports.length ? <p className="text-muted">还没有清洁版。选择法务复核人后导出。</p> : null}
        <div className="mt-3">
          <JsonForm url={`/api/v3/contracts/${id}/clean-export`} submitLabel="导出清洁版" fields={[{ name: "reviewerId", label: "法务复核人", options: reviewers.map((person) => ({ value: person.id, label: `${person.name} · ${person.title}` })) }]} />
        </div>
      </section>
    </div>
  );
}
