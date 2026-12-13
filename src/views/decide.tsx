import Link from "next/link";
import { ApprovalPanel } from "@/components/approval-flow";
import { JsonForm, PostButton, ReadGate } from "@/components/client";
import { DrillHeader } from "@/components/drill-header";
import { ModeToggle } from "@/components/mode-toggle";
import { yuan } from "@/components/ui";
import { contractDetail, listUsers } from "@/server/queries";
import { getUiMode } from "@/server/ui-mode";
import { Denied } from "./initiate";

export async function Decision({ userId, id, back }: { userId: string; id: string; back?: string }) {
  const [detail, mode, people] = await Promise.all([contractDetail(userId, id), getUiMode(userId), listUsers()]);
  if (!detail || detail.scopeDenied || detail.access !== "FULL") return <Denied access={detail?.scopeDenied ? "SCOPE" : detail?.access} />;
  const contract = detail.contract;
  const instance = contract.instances[0];
  const myTask = instance?.tasks.find((task) => task.assigneeId === userId && task.status === "PENDING" && task.kind === "VOTE");
  const votes = instance?.tasks.filter((task) => task.kind === "VOTE" && task.nodeCode === "NODE-05") || [];
  const voted = votes.filter((task) => task.status === "DONE").length;
  const countersign = detail.opinions.filter((opinion) => opinion.kind === "COUNTERSIGN");
  const high = contract.risks.filter((risk) => risk.level === "HIGH");
  const names = new Map(people.map((person) => [person.id, `${person.name} · ${person.title}`]));
  const card = contract.cards.find((item) => item.taskId === myTask?.id) || contract.cards.find((item) => item.userId === userId);
  return (
    <div className="space-y-3">
      <DrillHeader eyebrow="M-05 审批决策" title={contract.name} back={back || "/m/05"} meta={`${contract.contractNo} · 本系统是唯一主审批引擎，钉钉只同步结论`} />
      <div className="flex items-start justify-end gap-3">
        <div className="flex flex-col items-end gap-2">
          <ModeToggle mode={mode} />
          <div className="flex gap-2">
            <span className="tag bg-amber-50 text-amber-700">{contract.tierLabel}</span>
            {contract.urgent ? <span className="tag bg-warn-tint text-warn">! 加急</span> : null}
            {card ? <Link className="btn btn-ghost" href={`/m/06?id=${card.id}`}>我的决策卡</Link> : null}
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
      <section className="card grid grid-cols-1 gap-3 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="审批计价金额" value={yuan(contract.approvalAmount)} hint="本位币 · 含税" />
        <Stat label="金额档 / 决策线" value={contract.tierLabel || "—"} hint="销售管理小组" />
        <Stat label="未闭环高风险" value={`${high.filter((item) => !["RESOLVED", "INVALIDATED"].includes(item.status)).length}/${Math.max(high.length, 1)}`} hint="须逐项表态" />
        <Stat label="企查查 · 金额一致性" value="无高风险" hint="大小写 · 明细 · 表单一致" />
      </section>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.2fr_.8fr]">
        <div className="space-y-3">
          <ReadGate contractId={id} taskId={myTask?.id} initialMs={detail.session?.elapsedMs || 0} requiredMs={15000} expandedInitial={!!detail.session?.contextExpanded}>
            <p className="mt-2 text-sm text-slate-600">{contract.background}</p>
          </ReadGate>
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">! 红线区</h2>
            {high.map((risk) => (
              <div key={risk.id} className="mb-2 rounded-lg border border-danger-line bg-danger-tint p-3 text-sm">
                <div className="font-semibold">已接受风险 · {risk.ruleCode} {risk.title}</div>
                <p className="text-slate-600">{risk.detail}</p>
                <p className="text-xs text-slate-500">处置：{risk.reason || "待决策人表态"}</p>
              </div>
            ))}
            {contract.diffs.filter((diff) => diff.status === "PENDING" && diff.riskLevel === "HIGH").map((diff) => (
              <div key={diff.id} className="mb-2 rounded-lg border border-line bg-card p-3 text-sm">
                <div className="font-semibold">待处置回传差异 · 第 {diff.clauseNo} 条</div>
                <p>{diff.aiComment}</p>
              </div>
            ))}
            {contract.diffs.filter((diff) => diff.status === "EXPOSURE").map((diff) => (
              <div key={diff.id} className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm">
                <div className="font-semibold">保留敞口 · 第 {diff.clauseNo} 条</div>
                <p>{diff.aiComment}</p>
              </div>
            ))}
          </section>
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">专业会签意见 · 独立意见 {countersign.filter((item) => !item.hidden).length}/{countersign.length || 4}</h2>
            <table className="w-full text-left text-sm">
              <tbody>
                {countersign.map((opinion) => (
                  <tr key={opinion.id} className="border-t border-slate-100">
                    <td className="py-2">{opinion.userTitle}</td>
                    <td>{opinion.userName}</td>
                    <td>{opinion.hidden ? "提交前不可见" : opinion.conclusion === "AGREE" ? "同意" : opinion.conclusion}</td>
                    <td className="text-slate-500">{opinion.hidden ? "—" : opinion.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <div className="space-y-3">
          <section className="card p-4 text-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">销售管理小组投票</h2>
              <span>{voted}/{votes.length}</span>
            </div>
            {votes.map((task) => (
              <div key={task.id} className="flex items-center justify-between border-t border-slate-100 py-2 text-xs">
                <span>{names.get(task.assigneeId) || "审批人"}{task.isChair ? " · 组长" : ""}</span>
                <span>{task.status === "DONE" ? "已投票 · 锁定" : task.assigneeId === userId ? "待我投票" : "催办"}</span>
              </div>
            ))}
            <p className="mt-2 text-xs text-slate-500">多数决 + 组长一票否决。超时只催办，不自动同意。本人提交前不显示他人票。</p>
            {myTask ? (
              <div className="mt-3 space-y-2">
                <JsonForm
                  url="/api/v3/approvals/vote/votes"
                  submitLabel={myTask.isChair ? "同意（门槛满足后）" : "投同意"}
                  fields={[
                    { name: "taskId", label: "当前任务", options: [{ value: myTask.id, label: myTask.isChair ? "销售管理小组 · 组长票" : "销售管理小组 · 成员票" }] },
                    { name: "vote", label: "投票", options: [{ value: "APPROVE", label: "同意" }, { value: "REJECT", label: "反对" }, ...(myTask.isChair ? [{ value: "VETO", label: "否决（仅组长）" }] : [])] },
                    { name: "ack", label: "遗留高风险与保留敞口", options: [{ value: "1", label: "逐项知悉并同意" }, { value: "0", label: "尚未表态" }] },
                    { name: "reason", label: "理由（反对 / 否决必填）", placeholder: "填写与他人不同的理由" },
                  ]}
                />
                <p className="text-xs text-muted">同意前需展开背景并读满门槛。决策卡从「我的决策卡」进入，回调必须带签名头。</p>
              </div>
            ) : <p className="mt-3 text-xs text-muted">当前账号没有待投票任务。</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {votes.filter((task) => task.status === "PENDING" && task.assigneeId !== userId).map((task) => (
                <PostButton key={task.id} url="/api/v3/approvals/x/urge" payload={{ taskId: task.id }} label={`催办`} tone="ghost" />
              ))}
            </div>
          </section>
          <section className="card p-4 text-xs leading-5 text-slate-600">
            <h2 className="mb-1 text-sm font-semibold text-ink">判定规则（K3 · 3.5 节）</h2>
            <p>组长否决 → 立即否决，退回经办人。</p>
            <p>多数同意且组长同意 → 通过。</p>
            <p>多数同意但组长反对（未否决）/ 平票 → 升级董事长。</p>
            <p>多数反对且组长反对 → 不通过，退回可补正。</p>
            <p>成员未投票超时 → 催办，不得视为同意。</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div><div className="text-xs text-slate-400">{label}</div><div className="text-lg font-semibold">{value}</div><div className="text-xs text-slate-400">{hint}</div></div>;
}
