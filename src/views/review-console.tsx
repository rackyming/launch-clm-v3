"use client";

import { useState } from "react";

type Item = { id: string; ruleCode: string; title: string; level: string; detail: string; suggestion: string | null; status: string; action: string | null; draftJson: string | null };

export function ReviewConsole({ items, packageId, people }: { items: Item[]; packageId: string; people: { id: string; name: string }[] }) {
  const [index, setIndex] = useState(0);
  const [list, setList] = useState(items);
  const [text, setText] = useState(items[0]?.suggestion || "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const current = list[index];
  if (!current) return <p className="text-sm text-muted">暂无命中项</p>;
  const done = list.filter((item) => item.action || item.status === "RESOLVED" || item.status === "ACCEPTED" || item.status === "ESCALATED").length;

  async function run(action: string) {
    setMsg("");
    if (action === "FALSE_POSITIVE" && reason.trim().length < 5) return setMsg("误报原因至少 5 个字");
    if (action === "ACCEPT" && reason.trim().length < 2) return setMsg("接受风险必须填写理由");
    if (action === "DRAFT") {
      const res = await fetch(`/api/v3/risk/items/${current.id}/draft`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rewriteText: text, reason }) });
      const json = await res.json();
      setMsg(json.ok ? "已暂存" : json.error?.message);
      return;
    }
    if (action === "TRANSFER") {
      const res = await fetch(`/api/v3/risk/items/${current.id}/transfer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ toUserId: reason, reason: "转交会签" }) });
      const json = await res.json();
      if (!json.ok) return setMsg(json.error?.message);
    } else if (action === "FALSE_POSITIVE" || action === "REWRITE" || action === "ADOPT") {
      const res = await fetch(`/api/v3/risk/items/${current.id}/feedback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: action === "ADOPT" ? "ADOPT" : action === "REWRITE" ? "REWRITE" : "FALSE_POSITIVE", rewrite: text, fpReason: reason }) });
      const json = await res.json();
      if (!json.ok) return setMsg(json.error?.message);
      const dispose = await fetch(`/api/v3/risk/items/${current.id}/dispose`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: action === "FALSE_POSITIVE" ? "NO_RISK" : "FIXED", reason: reason || text || "已处置" }) });
      const disposed = await dispose.json();
      if (!disposed.ok) return setMsg(disposed.error?.message);
    } else if (action === "ACCEPT") {
      const res = await fetch(`/api/v3/risk/items/${current.id}/dispose`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "ACCEPT", reason }) });
      const json = await res.json();
      if (!json.ok) return setMsg(json.error?.message);
    }
    const next = list.map((item, itemIndex) => itemIndex === index ? { ...item, action, status: "RESOLVED" } : item);
    setList(next);
    const following = next.findIndex((item, itemIndex) => itemIndex > index && !item.action);
    setIndex(following >= 0 ? following : index);
    setText(next[following >= 0 ? following : index]?.suggestion || "");
    setReason("");
    setMsg("已保存并切到下一项");
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[220px_1fr]">
      <div className="space-y-1">
        <div className="text-xs text-muted">{done} / {list.length} 已处置 · 包 {packageId.slice(0, 8)}</div>
        {list.map((item, itemIndex) => (
          <button key={item.id} type="button" className={`block w-full rounded border-l-[3px] px-2 py-1 text-left text-xs ${itemIndex === index ? "border-brand bg-[#F3F4F6] text-ink" : "border-transparent bg-white"}`} onClick={() => { setIndex(itemIndex); setText(item.suggestion || ""); }}>
            {item.level === "HIGH" ? "! " : ""}{item.ruleCode} {item.title}
          </button>
        ))}
      </div>
      <div className="card p-4 text-sm">
        <div className="text-xs text-muted">{current.ruleCode} · {current.level}</div>
        <h3 className="font-semibold">{current.title}</h3>
        <p className="mt-1 text-muted">{current.detail}</p>
        <label className="mt-3 block text-xs text-muted">改写建议（可编辑）</label>
        <textarea className="field mt-1 h-28" value={text} maxLength={500} onChange={(event) => setText(event.target.value)} />
        <div className="text-right text-[11px] text-faint">{text.length} / 500</div>
        <label className="mt-2 block text-xs text-muted">误报原因 / 接受理由 / 转交对象</label>
        <input className="field mt-1" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="误报至少 5 字；转交时填写用户 ID" list="people" />
        <datalist id="people">{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</datalist>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-primary" type="button" onClick={() => run(text === (current.suggestion || "") ? "ADOPT" : "REWRITE")}>采纳改写</button>
          <button className="btn btn-ghost" type="button" onClick={() => run("FALSE_POSITIVE")}>标记误报</button>
          <button className="btn btn-ghost" type="button" onClick={() => run("ACCEPT")}>接受风险</button>
          <button className="btn btn-ghost" type="button" onClick={() => run("TRANSFER")}>转交会签</button>
          <button className="btn btn-ghost" type="button" onClick={() => run("DRAFT")}>暂存</button>
          <button className="btn btn-primary" type="button" onClick={() => run("REWRITE")}>保存处置并下一项</button>
        </div>
        {msg ? <p className="mt-2 text-xs text-muted">{msg}</p> : null}
      </div>
    </div>
  );
}
