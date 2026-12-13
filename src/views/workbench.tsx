import Link from "next/link";
import { Metric, tierTone, yuan } from "@/components/ui";
import { workbench } from "@/server/queries";

export async function Workbench({ userId }: { userId: string }) {
  const data = await workbench(userId);
  const date = new Intl.DateTimeFormat("zh-CN", { weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai" }).format(new Date());
  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <div>
          <div className="text-xs font-semibold text-action">M-01 工作台</div>
          <h1 className="text-xl font-semibold text-navy">工作台与待办中心</h1>
          <p className="mt-1 text-sm text-slate-500">{date} · 今天要处理什么、哪些紧急、哪些有风险（时间均为 UTC+8）</p>
        </div>
        <div className="flex gap-2">
          <Link className="btn btn-primary" href="/m/02">+ 发起合同</Link>
          <Link className="btn btn-ghost" href="/m/12">提交风险报告</Link>
          <Link className="btn btn-ghost" href="/m/14">检索台账</Link>
        </div>
      </div>
      <div className="grid grid-cols-[1fr_280px] gap-4">
        <div className="space-y-4">
          <div className="grid grid-cols-5 gap-3">
            <Metric label="待我处理" value={data.metrics.pending} hint={data.metrics.earliest ? `最早截止 ${data.metrics.earliest.slice(11, 16)}` : "暂无截止"} tone="text-action" />
            <Metric label="风险包高风险待处置" value={data.metrics.highOpen} hint={`含 ${data.metrics.aiOpen} 件 AI 未完成`} tone="text-risk-high" />
            <Metric label="我发起的在途" value={data.metrics.owned} hint={`${data.metrics.ownedOverdue} 件当前节点超时`} tone="text-red-600" />
            <Metric label="到期与提醒" value={data.metrics.reminders} hint="续约 T-30 · 原件截止" />
            <Metric label="本部门平均审批周期" value={data.metrics.cycleDays} hint="工作日 · KPI 目标 ≤ 4.0" tone="text-emerald-600" />
          </div>
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="text-sm font-semibold">待我处理 <span className="text-action">{data.tasks.length}</span></div>
              <div className="text-xs text-slate-400">禁止批量处理 · 点进单份合同逐项处置</div>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">合同名称 · 类型 · 相对方</th>
                  <th className="px-2 py-2 font-medium">金额档</th>
                  <th className="px-2 py-2 font-medium">当前节点</th>
                  <th className="px-2 py-2 font-medium">剩余时限</th>
                  <th className="px-2 py-2 font-medium">风险高/中/低</th>
                  <th className="px-4 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {data.tasks.map((task) => {
                  const due = task.dueAt ? new Date(task.dueAt).getTime() - Date.now() : 0;
                  const overdue = due < 0;
                  const hours = Math.abs(Math.round(due / 3600000));
                  return (
                    <tr key={task.id} className="border-t border-line align-top">
                      <td className="px-4 py-3">
                        <div className="font-medium">{task.contract.name}</div>
                        <div className="mt-1 flex flex-wrap gap-1 text-xs">
                          {task.contract.urgent ? <span className="tag bg-red-50 text-red-600">加急</span> : null}
                          {task.contract.simpleChannel ? <span className="tag bg-violet-50 text-violet-700">简易通道 K1</span> : null}
                          {task.contract.aiIncomplete ? <span className="tag bg-amber-50 text-amber-700">AI 未完成</span> : null}
                          <span className="text-slate-400">{task.contract.counterparty}</span>
                        </div>
                      </td>
                      <td className="px-2 py-3">
                        <div className={`tag ${tierTone(task.contract.amountTier)}`}>{task.contract.tierLabel}</div>
                        <div className="mt-1 text-xs text-slate-500">{yuan(task.contract.approvalAmount)}</div>
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">{task.nodeCode} {task.nodeName}</td>
                      <td className={`px-2 py-3 text-xs ${overdue ? "font-semibold text-red-600" : "text-slate-600"}`}>{overdue ? `已超时 ${hours} 小时` : `剩 ${hours} 小时`}</td>
                      <td className="px-2 py-3 text-xs">
                        <span className="mr-2 text-red-600">{task.contract.high}</span>
                        <span className="mr-2 text-amber-600">{task.contract.mid}</span>
                        <span className="text-emerald-600">{task.contract.low}</span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link className="btn btn-primary" href={task.kind === "VOTE" ? `/m/05?id=${task.contract.id}` : task.kind === "COUNTERSIGN" ? `/m/04?id=${task.contract.id}` : `/m/03?id=${task.contract.id}`}>处理</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">最近处理记录</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {data.recent.map((event) => (
                <li key={event.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className={`tag mr-2 ${event.action.includes("退回") ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>{event.action}</span>
                    {event.detail}
                  </div>
                  <span className="text-xs text-slate-400">{event.createdAt.toISOString().slice(5, 16).replace("T", " ")}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="text-sm font-semibold">待办分类</h2>
            <p className="mb-3 text-xs text-slate-400">按角色与数据范围</p>
            {[
              ["待我处置（风险包）", data.classes.risk],
              ["待我审批", data.classes.approval],
              ["待处理告警", data.classes.alert],
            ].map(([label, count]) => (
              <div key={String(label)} className="flex items-center justify-between border-t border-slate-100 py-2 text-sm">
                <span>{label}</span>
                <b>{count}</b>
              </div>
            ))}
          </section>
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">今日风险提醒</h2>
            <ul className="space-y-2 text-xs leading-5 text-slate-600">
              {data.notifications.map((item) => (
                <li key={item.id} className="rounded-lg bg-slate-50 px-2 py-2">• {item.body}</li>
              ))}
              {!data.notifications.length ? <li>当前角色没有新的提醒。</li> : null}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
