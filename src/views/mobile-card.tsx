"use client";

import { useEffect, useState } from "react";

export function MobileCard({
  cardId,
  name,
  party,
  amount,
  tier,
  summary,
  high,
  exposure,
  agreed,
  total,
  urgent,
  token = "",
}: {
  cardId: string;
  name: string;
  party: string;
  amount: string;
  tier: string;
  summary: string;
  high: number;
  exposure: number;
  agreed: number;
  total: number;
  urgent: boolean;
  token?: string;
}) {
  const [msg, setMsg] = useState("");
  async function act(action: string) {
    const res = await fetch("/api/v3/dingtalk/callback", {
      method: "POST",
      headers: { "content-type": "application/json", "x-yz-card-token": token },
      body: JSON.stringify({ cardId, action, reason: action === "REJECT" ? "移动端退回：付款节点未接受" : "", requestId: `${cardId}-${action}-${Date.now()}` }),
    });
    const json = await res.json();
    if (json.ok && json.data?.needH5) {
      location.href = json.data.h5;
      return;
    }
    if (!json.ok) setMsg(`${json.error?.code} ${json.error?.message}`);
    else setMsg("结论已写回主审批引擎");
  }
  return (
    <div className="min-h-screen bg-[#eef2f6] px-3 py-4 text-[#0f172a]">
      <div className="mb-2 text-center text-xs text-slate-400">9:41 · 工作通知 · 元征合同风控</div>
      <div className="rounded-2xl bg-[#1E1214] p-4 text-white">
        <div className="flex gap-2 text-xs">
          <span className="rounded bg-brand px-2 py-0.5 text-white">30 秒决策卡</span>
          {urgent ? <span className="rounded bg-red-500 px-2 py-0.5">加急</span> : null}
        </div>
        <h1 className="mt-2 text-lg font-semibold leading-6">{name}</h1>
        <p className="text-xs text-slate-300">{party}</p>
        <div className="mt-3 flex items-end justify-between">
          <div><div className="text-xs text-slate-400">审批计价金额</div><div className="text-2xl font-semibold">{amount}</div></div>
          <div className="rounded bg-amber-400 px-2 py-1 text-xs font-semibold text-amber-950">{tier} · 销售管理小组</div>
        </div>
      </div>
      <section className="mt-3 rounded-2xl bg-white p-4 text-sm shadow-sm">
        <div className="flex justify-between"><b>有条件可签</b><span className="text-xs text-slate-400">AI 待确认意见，以合同原文为准</span></div>
        <p className="mt-1 text-xs text-slate-500">{summary}</p>
        <div className="mt-3 text-xs font-semibold text-red-600">红线区</div>
        <ul className="mt-1 space-y-1 text-xs text-slate-600">
          <li>高风险遗留 {high} 项 · RULE-23 权利义务不对等</li>
          <li>已接受风险 {high} 项 · 保留敞口 {exposure} 项</li>
          <li>企查查 无高风险告警 · 金额大小写、明细、表单一致</li>
          <li>会签已完成 · 小组 {agreed}/{total} 已投 · 本人投票前不显示他人结论</li>
        </ul>
      </section>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button className="btn btn-ghost" onClick={() => act("REJECT")}>退回</button>
        <a className="btn btn-ghost" href={`/mobile/dingtalk/${cardId}/h5`}>查看详情</a>
        <button className="btn btn-primary" onClick={() => act("AGREE")}>同意</button>
      </div>
      {msg ? <p className="mt-2 text-xs text-red-600">{msg}</p> : null}
      <p className="mt-3 text-center text-[11px] text-slate-400">卡片动作回调 API-038。门槛不满足时拉起内嵌 H5，不在卡片上直接同意。</p>
    </div>
  );
}

export function MobileH5({
  cardId,
  name,
  initialMs,
  requiredMs,
  expanded,
  background,
  risks,
  exposures,
  nonHits,
  token = "",
}: {
  cardId: string;
  name: string;
  initialMs: number;
  requiredMs: number;
  expanded: boolean;
  background: string;
  risks: { title: string; detail: string }[];
  exposures: { title: string; detail: string }[];
  nonHits: string[];
  token?: string;
}) {
  const [ms, setMs] = useState(initialMs);
  const [open, setOpen] = useState(expanded);
  const [paused, setPaused] = useState(false);
  const [reads, setReads] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!open) return;
    let bucket = 0;
    const timer = window.setInterval(() => {
      const hidden = document.hidden;
      setPaused(hidden);
      if (hidden) return;
      bucket += 1000;
      setMs((value) => value + 1000);
      if (bucket >= 5000) {
        const delta = bucket;
        bucket = 0;
        fetch(`/api/v3/dingtalk/${cardId}/heartbeat`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-yz-card-token": token },
          body: JSON.stringify({ deltaMs: delta, contextExpanded: true, foreground: true }),
        }).catch(() => undefined);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, cardId]);
  const sec = Math.min(99, Math.floor(ms / 1000));
  const need = Math.ceil(requiredMs / 1000);
  const ready = open && ms >= requiredMs && reason.trim().length > 0 && nonHits.every((item) => reads[item]);
  return (
    <div className="min-h-screen bg-[#f5f7fa] px-3 py-4">
      <div className="text-center text-xs text-slate-400">9:41 · 合同决策详情</div>
      <h1 className="mt-1 text-base font-semibold">{name}</h1>
      <div className="mt-2 rounded-xl bg-white p-3">
        <div className="flex items-center justify-between text-sm"><span>K6 阅读计时</span><b className={ms >= requiredMs ? "text-emerald-600" : "text-red-600"}>{String(sec).padStart(2, "0")}s / {need}s {paused ? "暂停" : ""}</b></div>
        <div className="mt-2 h-1.5 rounded bg-slate-100"><div className="h-full bg-progress" style={{ width: `${Math.min(100, (ms / requiredMs) * 100)}%` }} /></div>
        {!open ? <button className="btn btn-primary mt-2" onClick={() => setOpen(true)}>展开背景并开始计时</button> : <p className="mt-2 text-xs leading-5 text-slate-600">{background}</p>}
      </div>
      {risks.map((risk) => (
        <section key={risk.title} className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
          <div className="font-semibold text-red-700">{risk.title}</div>
          <p className="text-xs text-slate-600">{risk.detail}</p>
          <div className="mt-2 text-xs text-emerald-700">知悉并同意</div>
        </section>
      ))}
      {exposures.map((item) => (
        <section key={item.title} className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <div className="font-semibold">{item.title}</div>
          <p className="text-xs">{item.detail}</p>
        </section>
      ))}
      <label className="mt-3 block text-xs text-slate-500">理由（必填，不得与他项相同）
        <textarea className="field mt-1" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="知悉 RULE-23 已接受风险，并保留 7.2 条响应时限敞口" />
      </label>
      <section className="mt-3 rounded-xl bg-white p-3 text-sm">
        <div className="font-semibold">未命中项抽样已阅</div>
        {nonHits.map((item) => (
          <label key={item} className="mt-2 flex items-center justify-between text-xs">
            <span>{item}</span>
            <input type="checkbox" checked={!!reads[item]} onChange={(event) => setReads((prev) => ({ ...prev, [item]: event.target.checked }))} />
          </label>
        ))}
      </section>
      <button
        className="btn btn-primary mt-3 w-full"
        disabled={!ready}
        onClick={async () => {
          const res = await fetch("/api/v3/dingtalk/callback", {
            method: "POST",
            headers: { "content-type": "application/json", "x-yz-card-token": token },
            body: JSON.stringify({ cardId, action: "AGREE", reason, requestId: `${cardId}-h5-${Date.now()}` }),
          });
          const json = await res.json();
          if (!json.ok || json.data?.needH5) setMsg(json.data?.message || json.error?.message || "门槛未满足");
          else setMsg("已同意，结论已回写主系统");
        }}
      >
        {ready ? "确认同意" : "确认同意（门槛未满足）"}
      </button>
      {msg ? <p className="mt-2 text-xs text-red-600">{msg}</p> : null}
    </div>
  );
}
