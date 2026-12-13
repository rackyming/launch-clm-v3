"use client";

import { useState } from "react";

export function RuleEditor() {
  const [code, setCode] = useState("RULE-NEW");
  const [question, setQuestion] = useState("");
  const [action, setAction] = useState("WARN");
  const [msg, setMsg] = useState("");

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json();
    setMsg(json.ok ? "已写入规则草稿" : `${json.error?.code || ""} ${json.error?.message || "失败"}`);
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
        <button className="btn btn-primary" type="button" onClick={() => post(`/api/v3/rules/${code}/submit-review`, {})}>提交双人复核</button>
      </div>
      <p className="text-xs text-muted">起草人与复核人不能为同一账号，否则返回 ERR-RULE-001。BLOCK 级规则不可关闭。</p>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}

export function RouteEditor() {
  const [msg, setMsg] = useState("");
  const bands = [
    { minAmount: 0, maxAmount: 100000, label: "0–10 万", nodes: ["业务线负责人"], days: 2 },
    { minAmount: 100000, maxAmount: 1000000, label: "10–100 万", nodes: ["法务审查", "财务审查"], days: 3 },
    { minAmount: 1000000, maxAmount: 5000000, label: "100–500 万", nodes: ["审批决策人"], days: 5 },
    { minAmount: 5000000, maxAmount: null, label: "500 万以上", nodes: ["管理小组多数决"], days: 7 },
  ];

  async function send(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : "{}" });
    const json = await res.json();
    setMsg(json.ok ? "金额档已更新" : `${json.error?.code || ""} ${json.error?.message || "失败"}`);
  }

  return (
    <section className="card space-y-2 p-4 text-sm">
      <h2 className="font-semibold">金额档草稿</h2>
      <ul className="text-xs text-muted">
        {bands.map((band) => <li key={band.label}>{band.label} · {band.nodes.join(" + ")} · {band.days} 天</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost" type="button" onClick={() => send("/api/v3/routes", "PUT", { bands })}>保存草稿</button>
        <button className="btn btn-primary" type="button" onClick={() => send("/api/v3/routes/submit-review", "POST")}>提交双人复核</button>
      </div>
      <p className="text-xs text-muted">区间必须从 0 连续到不封顶。复核人默认是超级管理员，且不能与起草人相同。</p>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}
