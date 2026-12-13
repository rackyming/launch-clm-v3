"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { URGENCY_ORDER, urgencyOf, type BoardTask, type Urgency } from "@/domain/flow-view";
import { Avatar } from "./avatar";
import { tierTone, yuan } from "./ui";

function taskHref(task: BoardTask) {
  if (task.kind === "VOTE") return `/m/05?id=${task.contract.id}`;
  if (task.kind === "COUNTERSIGN") return `/m/04?id=${task.contract.id}`;
  return `/m/03?id=${task.contract.id}`;
}

function dueText(dueAt: string | null) {
  if (!dueAt) return "无截止时间";
  const due = new Date(dueAt).getTime() - Date.now();
  const hours = Math.abs(Math.round(due / 3600000));
  return due < 0 ? `已超时 ${hours} 小时` : `剩 ${hours} 小时`;
}

function RiskDots({ high, mid, low }: { high: number; mid: number; low: number }) {
  if (high > 0) return <span className="tag bg-red-50 text-red-700">高风险 {high}</span>;
  if (mid > 0) return <span className="tag bg-amber-50 text-amber-700">中风险 {mid}</span>;
  return <span className="tag bg-emerald-50 text-emerald-700">低风险 {low || "平稳"}</span>;
}

const URGENCY_BAR: Record<Urgency, string> = {
  overdue: "bg-red-500",
  urgent: "bg-orange-500",
  soon: "bg-amber-400",
  normal: "bg-action",
};

export function TaskBoard({ tasks }: { tasks: BoardTask[] }) {
  const [groupBy, setGroupBy] = useState<"urgency" | "type">("urgency");
  const groups = useMemo(() => {
    if (groupBy === "type") {
      const map = new Map<string, BoardTask[]>();
      for (const task of tasks) {
        const key = task.contract.categoryL1 || "未分类";
        map.set(key, [...(map.get(key) || []), task]);
      }
      return [...map.entries()].map(([label, items]) => ({ key: label, label, hint: "按合同类型归在一起", items }));
    }
    return URGENCY_ORDER.map((item) => ({
      key: item.key,
      label: item.label,
      hint: item.hint,
      items: tasks.filter((task) => urgencyOf({ dueAt: task.dueAt, urgent: task.contract.urgent }) === item.key),
    })).filter((group) => group.items.length);
  }, [groupBy, tasks]);

  if (!tasks.length) {
    return <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">当前没有待办。无权查看的合同不会出现在这里。</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-navy">待我处理 <span className="text-action">{tasks.length}</span></div>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="group" aria-label="待办分组">
          <button type="button" className={`rounded-md px-2.5 py-1 ${groupBy === "urgency" ? "bg-white text-navy shadow-sm" : "text-slate-500"}`} onClick={() => setGroupBy("urgency")}>
            按紧急程度
          </button>
          <button type="button" className={`rounded-md px-2.5 py-1 ${groupBy === "type" ? "bg-white text-navy shadow-sm" : "text-slate-500"}`} onClick={() => setGroupBy("type")}>
            按合同类型
          </button>
        </div>
      </div>
      {groups.map((group) => (
        <section key={group.key}>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-navy">{group.label}</h2>
            <span className="text-xs text-slate-400">{group.hint} · {group.items.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {group.items.map((task) => {
              const overdue = task.dueAt ? new Date(task.dueAt).getTime() < Date.now() : false;
              const urgency = urgencyOf({ dueAt: task.dueAt, urgent: task.contract.urgent });
              const money = task.contract.access === "FULL" ? yuan(task.contract.approvalAmount) : "无金额权";
              return (
                <article key={task.id} className="card relative overflow-hidden p-4">
                  <span className={`absolute inset-y-0 left-0 w-1.5 ${URGENCY_BAR[urgency]}`} />
                  <div className="flex items-start justify-between gap-3 pl-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold text-navy">{task.contract.name}</h3>
                      <p className="mt-1 text-sm text-slate-500">{task.contract.counterparty || "未登记相对方"}</p>
                    </div>
                    <RiskDots high={task.contract.high} mid={task.contract.mid} low={task.contract.low} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 pl-2">
                    <span className="text-lg font-semibold text-ink">{money}</span>
                    <span className={`tag ${tierTone(task.contract.amountTier)}`}>{task.contract.tierLabel}</span>
                    {task.contract.urgent ? <span className="tag bg-red-50 text-red-600">加急</span> : null}
                    {task.contract.simpleChannel ? <span className="tag bg-violet-50 text-violet-700">简易通道</span> : null}
                    {task.contract.aiIncomplete ? <span className="tag bg-amber-50 text-amber-700">AI 未完成</span> : null}
                  </div>
                  <div className="mt-2 pl-2 text-xs text-slate-500">
                    当前节点 {task.nodeCode} {task.nodeName}
                    <span className={`ml-2 ${overdue ? "font-semibold text-red-600" : ""}`}>{dueText(task.dueAt)}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pl-2 pt-3">
                    <Avatar name={task.contract.ownerName || "经"} size={32} />
                    <div className="min-w-0 text-sm">
                      <div className="text-xs text-slate-400">经办人</div>
                      <div className="truncate font-medium">{task.contract.ownerName || "未指定"}</div>
                    </div>
                    <Link className="btn btn-primary ml-auto" href={taskHref(task)}>
                      处理
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      <p className="text-xs text-slate-400">一次只处理一份合同。这里不提供批量同意。</p>
    </div>
  );
}
