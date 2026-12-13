import Link from "next/link";
import { ApprovalPanel } from "@/components/approval-flow";
import { JsonForm, PostButton, ReadGate } from "@/components/client";
import { ModeToggle } from "@/components/mode-toggle";
import { levelLabel, levelTone, tierTone, yuan } from "@/components/ui";
import { contractDetail, listUsers } from "@/server/queries";
import { getUiMode } from "@/server/ui-mode";
import { ReviewConsole } from "./review-console";
import { Denied } from "./initiate";

export async function ReviewDesk({ userId, id = "c-byd" }: { userId: string; id?: string }) {
  const [detail, mode, people] = await Promise.all([contractDetail(userId, id), getUiMode(userId), listUsers()]);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const pkg = contract.packages.find((item) => item.assigneeId === userId) || contract.packages[0];
  const active = pkg?.items.find((item) => item.level === "HIGH") || pkg?.items[0];
  const counts = { high: contract.risks.filter((r) => r.level === "HIGH").length, mid: contract.risks.filter((r) => r.level === "MID").length, low: contract.risks.filter((r) => r.level === "LOW").length };
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-action">M-04 审查处置工作台</div>
          <h1 className="text-lg font-semibold">{contract.name}</h1>
          <p className="text-xs text-slate-500">{contract.contractNo} · {contract.parties[0]?.counterparty.name} · {yuan(contract.approvalAmount)} · {contract.currentNode}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ModeToggle mode={mode} />
          <div className="flex gap-2">
            <span className={`tag ${tierTone(contract.amountTier)}`}>{contract.tierLabel}</span>
            {contract.urgent ? <span className="tag bg-red-50 text-red-600">加急</span> : null}
            <Link className="btn btn-ghost" href={`/m/05?id=${id}`}>审批决策</Link>
          </div>
        </div>
      </div>
      <ApprovalPanel
        mode={mode}
        currentNode={contract.currentNode}
        tasks={contract.instances.flatMap((instance) => instance.tasks).map((task) => ({
          nodeCode: task.nodeCode,
          nodeName: task.nodeName,
          status: task.status,
          assigneeId: task.assigneeId,
          roleCode: task.roleCode,
          kind: task.kind,
        }))}
        opinions={detail.opinions.map((opinion) => ({
          userId: opinion.userId,
          kind: opinion.kind,
          hidden: opinion.hidden,
          conclusion: opinion.hidden ? "" : opinion.conclusion,
          reason: opinion.hidden ? null : opinion.reason,
          userName: opinion.userName,
          userTitle: opinion.userTitle,
        }))}
        people={people.map((person) => ({ id: person.id, name: person.name, roleCode: person.roleCode, title: person.title }))}
      />
      <ReadGate contractId={id} taskId={pkg?.id} initialMs={detail.session?.elapsedMs || 0} requiredMs={15000} expandedInitial={!!detail.session?.contextExpanded} />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_420px]">
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">合同原文 · v{contract.versionNo}</h2>
          <div className="space-y-2">
            {contract.clauses.map((clause) => (
              <div key={clause.id} className={`rounded-lg border px-3 py-2 text-sm ${clause.highlight === "high" ? "border-red-300 bg-red-50" : clause.highlight === "mid" || clause.highlight === "exposure" ? "border-amber-300 bg-amber-50" : clause.highlight === "low" ? "border-emerald-300 bg-emerald-50" : "border-slate-100"}`}>
                <div className="text-xs font-semibold text-slate-500">{clause.title}</div>
                {clause.text}
              </div>
            ))}
            {!contract.clauses.length ? <pre className="whitespace-pre-wrap text-sm">{contract.bodyText}</pre> : null}
          </div>
        </section>
        <div className="space-y-3">
          {pkg ? <ReviewConsole items={pkg.items.map((item) => ({ id: item.id, ruleCode: item.ruleCode, title: item.title, level: item.level, detail: item.detail, suggestion: item.suggestion, status: item.status, action: item.action, draftJson: item.draftJson }))} packageId={pkg.id} people={people.map((person) => ({ id: person.id, name: person.name }))} /> : null}
          <section className="card p-4 text-sm">
            <div className="mb-2 flex justify-between text-xs text-slate-500">
              <span>应识别 {contract.risks.length + (pkg?.nonHits.length || 0)} · 命中 {contract.risks.length}</span>
              <span>高 {counts.high} · 中 {counts.mid} · 低 {counts.low}</span>
            </div>
            {active ? (
              <div>
                <div className={`tag ${levelTone(active.level)}`}>{levelLabel(active.level)} {active.ruleCode}</div>
                <h3 className="mt-2 font-semibold">{active.title}</h3>
                <p className="mt-1 text-slate-600">{active.detail}</p>
                <p className="mt-2 text-xs text-slate-500">建议：{active.suggestion}</p>
                <div className="mt-3 flex gap-2">
                  <PostButton url={`/api/v3/risk/items/${active.id}/feedback`} payload={{ type: "ADOPT" }} label="采纳" />
                  <PostButton url={`/api/v3/risk/items/${active.id}/feedback`} payload={{ type: "REWRITE", rewrite: "建议改为对称逾期付款违约金" }} label="改写" tone="ghost" />
                  <PostButton url={`/api/v3/risk/items/${active.id}/feedback`} payload={{ type: "FALSE_POSITIVE", fpReason: "行业惯例且已有其他约束" }} label="误报" tone="ghost" />
                </div>
                {pkg && pkg.assigneeId === userId && pkg.status !== "SUBMITTED" ? (
                  <div className="mt-3">
                    <JsonForm
                      url={`/api/v3/risk/items/${active.id}/dispose`}
                      submitLabel="保存本项"
                      fields={[
                        { name: "action", label: "处置动作", options: [
                          { value: "FIXED", label: "FIXED 已修改" },
                          { value: "NO_RISK", label: "NO_RISK 确认无风险" },
                          { value: "ACCEPT", label: "ACCEPT 接受风险" },
                          { value: "ESCALATE", label: "ESCALATE 转派" },
                          { value: "RETAIN", label: "RETAIN 保留敞口" },
                        ] },
                        { name: "reason", label: "处置理由（不得为空，不得与他项完全相同）", placeholder: "填写本项单独理由" },
                      ]}
                    />
                  </div>
                ) : <p className="mt-3 text-xs text-slate-500">已处置：{active.action} · {active.reason}</p>}
              </div>
            ) : <p>此合同还没有定向风险包。</p>}
          </section>
          <section className="card divide-y divide-slate-100">
            {contract.risks.map((risk) => (
              <div key={risk.id} className="flex items-start justify-between gap-2 px-4 py-2 text-xs">
                <div>
                  <span className={`tag ${levelTone(risk.level)}`}>{levelLabel(risk.level)}</span>
                  <span className="ml-2 font-semibold">{risk.ruleCode}</span>
                  <div className="text-slate-500">{risk.title}</div>
                </div>
                <span className="text-slate-400">{risk.status === "ACCEPTED" ? "已接受" : risk.status === "RESOLVED" ? "已保存" : risk.aiIncomplete ? "AI 未完成" : "待处置"}</span>
              </div>
            ))}
          </section>
          {pkg ? (
            <section className="card p-4 text-sm">
              <div className="mb-2 font-semibold">未命中项抽样已阅</div>
              {pkg.nonHits.map((item) => (
                <div key={item.id} className="mb-2 flex items-center justify-between text-xs">
                  <span>{item.ruleCode} {item.title}</span>
                  {item.read ? <span className="text-emerald-600">已阅</span> : <PostButton url={`/api/v3/risk/packages/${pkg.id}/read`} payload={{ nonHitId: item.id }} label="已阅" tone="ghost" />}
                </div>
              ))}
              {pkg.assigneeId === userId && pkg.status !== "SUBMITTED" ? (
                <JsonForm url={`/api/v3/risk/packages/${pkg.id}/submit`} submitLabel="提交独立意见" fields={[{ name: "conclusion", label: "结论", options: [{ value: "AGREE", label: "同意" }, { value: "RETURN", label: "退回" }] }, { name: "opinion", label: "意见", placeholder: "独立意见，提交前其他会签人不可见" }]} />
              ) : <div className="text-xs text-emerald-700">风险包状态 {pkg.status}。专业会签在全部同意前互不可见。</div>}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
