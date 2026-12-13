"use client";

import { useState } from "react";
import { explainError } from "@/domain/errors";
import { pushToast } from "@/components/client";

export function RuleEditor() {
  const [code, setCode] = useState("");
  const [question, setQuestion] = useState("");
  const [action, setAction] = useState("WARN");
  const [msg, setMsg] = useState("");

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json();
    const text = json.ok ? "已写入规则草稿" : explainError(json.error?.code, json.error?.message);
    setMsg(text);
    pushToast(json.ok ? "ok" : "err", text);
    if (json.ok) location.reload();
  }

  return (
    <section className="card space-y-2 p-4 text-sm">
      <h2 className="font-semibold">新增规则草稿</h2>
      <div className="grid gap-2 md:grid-cols-3">
        <input className="field" value={code} onChange={(event) => setCode(event.target.value)} placeholder="编号" />
        <input className="field" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="规则问题" />
        <select className="field" value={action} onChange={(event) => setAction(event.target.value)}>
          <option value="WARN">WARN</option>
          <option value="BLOCK">BLOCK</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost" type="button" onClick={() => post("/api/v3/rules", { code, question, action })}>保存草稿</button>
        <button className="btn btn-primary" type="button" onClick={() => post(`/api/v3/rules/${code}/submit-review`, {})} disabled={!code}>提交双人复核</button>
      </div>
      <p className="text-xs text-muted">起草人与复核人不能为同一账号。</p>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}

type Band = { minAmount: number; maxAmount: number | null; label: string; nodes: string[]; days: number; status?: string };

export function RouteEditor({ initial, canWrite, canReview }: { initial: Band[]; canWrite: boolean; canReview: boolean }) {
  const [bands, setBands] = useState<Band[]>(initial.filter((band) => band.status !== "ARCHIVED"));
  const [msg, setMsg] = useState("");

  async function send(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : "{}" });
    const json = await res.json();
    const text = json.ok ? "金额档已更新" : explainError(json.error?.code, json.error?.message);
    setMsg(text);
    pushToast(json.ok ? "ok" : "err", text);
    if (json.ok) location.reload();
  }

  return (
    <section className="card space-y-2 p-4 text-sm">
      <h2 className="font-semibold">金额档</h2>
      {bands.map((band, index) => (
        <div key={`${band.label}-${index}`} className="grid gap-2 md:grid-cols-5">
          <input className="field" type="number" value={band.minAmount} onChange={(event) => setBands((list) => list.map((item, i) => i === index ? { ...item, minAmount: Number(event.target.value) } : item))} />
          <input className="field" type="number" value={band.maxAmount ?? ""} placeholder="不封顶留空" onChange={(event) => setBands((list) => list.map((item, i) => i === index ? { ...item, maxAmount: event.target.value === "" ? null : Number(event.target.value) } : item))} />
          <input className="field" value={band.label} onChange={(event) => setBands((list) => list.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
          <input className="field" type="number" value={band.days} onChange={(event) => setBands((list) => list.map((item, i) => i === index ? { ...item, days: Number(event.target.value) } : item))} />
          <input className="field" value={band.nodes.join(",")} onChange={(event) => setBands((list) => list.map((item, i) => i === index ? { ...item, nodes: event.target.value.split(",").map((node) => node.trim()).filter(Boolean) } : item))} />
        </div>
      ))}
      {!bands.length ? <p className="text-xs text-muted">还没有金额档。添加一档后从 0 连续排到不封顶。</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost" type="button" onClick={() => setBands((list) => [...list, { minAmount: list.at(-1)?.maxAmount ?? 0, maxAmount: null, label: "新档", nodes: [], days: 3 }])}>添加一档</button>
        {canWrite ? <button className="btn btn-ghost" type="button" onClick={() => send("/api/v3/routes", "PUT", { bands })}>保存草稿</button> : <span className="text-xs text-muted">🔒 没有配置写入权</span>}
        {canWrite ? <button className="btn btn-primary" type="button" onClick={() => send("/api/v3/routes/submit-review", "POST")}>提交双人复核</button> : null}
        {canReview ? <button className="btn btn-primary" type="button" onClick={() => send("/api/v3/routes/review", "POST", { decision: "APPROVE" })}>复核通过</button> : null}
        {canReview ? <button className="btn btn-ghost" type="button" onClick={() => send("/api/v3/routes/review", "POST", { decision: "REJECT" })}>驳回</button> : null}
      </div>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}
