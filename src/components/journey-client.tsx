"use client";

import { useMemo, useState } from "react";
import { explainError } from "@/domain/errors";
import { pushToast } from "@/components/client";

async function post(url: string, payload: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const json = await res.json();
  if (!json.ok) {
    const text = explainError(json.error?.code, json.error?.message);
    pushToast("err", text);
    return { ok: false as const, message: text };
  }
  pushToast("ok", json.data?.message || "已完成");
  if (json.data?.next) location.href = json.data.next;
  else location.reload();
  return { ok: true as const, data: json.data };
}

export function FeedbackActions({ riskId }: { riskId: string }) {
  const [open, setOpen] = useState<"REWRITE" | "FALSE_POSITIVE" | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  async function send(type: "ADOPT" | "REWRITE" | "FALSE_POSITIVE", note?: string) {
    const body = type === "REWRITE" ? { type, rewrite: note } : type === "FALSE_POSITIVE" ? { type, fpReason: note } : { type };
    const result = await post(`/api/v3/risk/items/${riskId}/feedback`, body);
    if (!result.ok) setMsg(result.message);
    else setMsg(result.data?.message || "已记录，进入 M-19 候选池");
  }
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" type="button" onClick={() => send("ADOPT")}>采纳</button>
        <button className="btn btn-ghost" type="button" onClick={() => setOpen("REWRITE")}>改写</button>
        <button className="btn btn-ghost" type="button" onClick={() => setOpen("FALSE_POSITIVE")}>误报</button>
      </div>
      {open ? (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); const value = text.trim(); if (value.length < 5) { setMsg("请至少填写 5 个字，且不要重复提交同一句"); return; } void send(open, value); }}>
          <textarea className="field" value={text} onChange={(event) => setText(event.target.value)} placeholder={open === "REWRITE" ? "写出建议改成的条款" : "说明为何判定为误报"} required />
          <button className="btn btn-primary" type="submit">提交并进入候选池</button>
        </form>
      ) : null}
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </div>
  );
}

export function ArchiveCaseForm({ contractId, locations, expected }: { contractId: string; locations: string[]; expected: { page: number; qr: string }[] }) {
  const [pages, setPages] = useState(expected.map((page) => ({ pageNo: page.page, actual: "" })));
  const [msg, setMsg] = useState("");
  return (
    <div className="space-y-3">
      <form className="card space-y-2 p-4" onSubmit={async (event) => {
        event.preventDefault();
        const result = await post(`/api/v3/contracts/${contractId}/signed-returns`, { pages });
        if (!result.ok) setMsg(result.message);
      }}>
        <h2 className="text-sm font-semibold">逐页回传比对</h2>
        {pages.length ? pages.map((page, index) => (
          <label key={page.pageNo} className="block text-xs text-muted">
            第 {page.pageNo} 页 · 定稿码 {expected[index]?.qr}
            <input className="field mt-1" value={page.actual} onChange={(event) => setPages((list) => list.map((item) => item.pageNo === page.pageNo ? { ...item, actual: event.target.value } : item))} placeholder="粘贴扫描识别文本" required />
          </label>
        )) : <p className="text-sm text-muted">尚未打印页锁，不能做逐页比对。</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" type="submit" disabled={!pages.length}>提交 OCR 比对</button>
          <button className="btn btn-ghost" type="button" disabled={!expected.length} onClick={() => setPages(expected.map((page) => ({ pageNo: page.page, actual: page.qr })))}>填入定稿码，表示四页一致</button>
        </div>
        {msg ? <p className="text-xs text-muted">{msg}</p> : null}
      </form>
      <form className="card space-y-2 p-4" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const result = await post(`/api/v3/archives/${contractId}/accept`, {
          location: String(data.get("location") || ""),
          originals: Number(data.get("originals") || 0),
          financeCopy: data.get("financeCopy") === "true",
        });
        if (!result.ok) setMsg(result.message);
      }}>
        <h2 className="text-sm font-semibold">档案验收</h2>
        {locations.length ? (
          <select className="field" name="location" required defaultValue={locations[0]}>{locations.map((location) => <option key={location}>{location}</option>)}</select>
        ) : <input className="field" name="location" placeholder="库位，将写入档案记录" required />}
        <input className="field" name="originals" type="number" min={2} defaultValue={2} required />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="financeCopy" value="true" defaultChecked /> 财务原件已登记</label>
        <button className="btn btn-primary" type="submit">验收归档</button>
      </form>
    </div>
  );
}

export function HandoverForm({ users }: { users: { id: string; name: string; title: string }[] }) {
  const [fromId, setFromId] = useState(users[0]?.id || "");
  const [toId, setToId] = useState(users[1]?.id || "");
  const [queue, setQueue] = useState<{ contracts: { id: string; name: string; contractNo: string; status: string }[]; tasks: { contractId: string; contractName: string }[] }>({ contracts: [], tasks: [] });
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  async function load(id: string) {
    setFromId(id);
    const res = await fetch(`/api/v3/admin/handover/queue?fromId=${encodeURIComponent(id)}`);
    const json = await res.json();
    if (!json.ok) { setMsg(explainError(json.error?.code, json.error?.message)); return; }
    setQueue(json.data);
    setPicked(json.data.contracts.map((contract: { id: string }) => contract.id));
  }
  const names = useMemo(() => new Map(users.map((user) => [user.id, user.name])), [users]);
  return (
    <section className="card space-y-2 p-4 text-sm">
      <h2 className="font-semibold">发起交接</h2>
      <div className="grid gap-2 md:grid-cols-2">
        <select className="field" value={fromId} onChange={(event) => void load(event.target.value)}><option value="">选择交出人</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.title}</option>)}</select>
        <select className="field" value={toId} onChange={(event) => setToId(event.target.value)}><option value="">选择接任人</option>{users.filter((user) => user.id !== fromId).map((user) => <option key={user.id} value={user.id}>{user.name} · {user.title}</option>)}</select>
      </div>
      {queue.contracts.map((contract) => (
        <label key={contract.id} className="flex items-center gap-2">
          <input type="checkbox" checked={picked.includes(contract.id)} onChange={(event) => setPicked((list) => event.target.checked ? [...list, contract.id] : list.filter((id) => id !== contract.id))} />
          {contract.contractNo} {contract.name} · {contract.status}
        </label>
      ))}
      {queue.tasks.length ? <p className="text-xs text-muted">待办 {queue.tasks.length} 条将随合同交给 {names.get(toId) || "接任人"}。</p> : null}
      <textarea className="field" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="交接原因" />
      <button className="btn btn-primary" type="button" onClick={async () => {
        if (!fromId || !toId || !picked.length || reason.trim().length < 2) { setMsg("请选择双方、至少一份合同，并填写原因"); return; }
        const result = await post("/api/v3/admin/handover", { fromId, toId, contractIds: picked, reason });
        if (!result.ok) setMsg(result.message);
      }}>确认交接</button>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}

export function ImportWorkbench() {
  const [rows, setRows] = useState<{ fileName: string; name: string; counterparty: string; amount?: number; ok: boolean }[]>([]);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [batchId, setBatchId] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <section className="card space-y-2 p-4 text-sm">
      <h2 className="font-semibold">新批次</h2>
      <input className="field" value={name} onChange={(event) => setName(event.target.value)} placeholder="批次名称" />
      <input className="field" type="file" accept=".csv,.txt,.json" onChange={async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        const parsed = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(1).map((line) => {
          const [fileName, title, counterparty, amount] = line.split(",");
          return { fileName: fileName || file.name, name: title || "", counterparty: counterparty || "", amount: amount ? Number(amount) : undefined, ok: Boolean(title && counterparty) };
        });
        setRows(parsed.length ? parsed : [{ fileName: file.name, name: "", counterparty: "", ok: false }]);
      }} />
      {rows.map((row, index) => (
        <div key={`${row.fileName}-${index}`} className="text-xs text-muted">{row.ok ? "可导入" : "失败行"} · {row.fileName} · {row.name || "缺名称"} · {row.counterparty || "缺相对方"}</div>
      ))}
      <button className="btn btn-primary" type="button" onClick={async () => {
        const result = await post("/api/v3/import/batches", { name: name || "历史批次", items: rows });
        if (!result.ok) setMsg(result.message);
      }}>按映射导入</button>
      <div className="flex gap-2">
        <input className="field" value={batchId} onChange={(event) => setBatchId(event.target.value)} placeholder="回滚批次 ID" />
        <input className="field" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="回滚理由，必填" />
        <button className="btn btn-danger" type="button" onClick={async () => {
          if (reason.trim().length < 2 || !batchId) { setMsg("请填写批次和回滚理由"); return; }
          const result = await post(`/api/v3/import/batches/${batchId}/rollback`, { reason });
          if (!result.ok) setMsg(result.message);
        }}>整批回滚</button>
      </div>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </section>
  );
}

export function WhitelistEditor({ canWrite, canReview }: { canWrite: boolean; canReview: boolean }) {
  const [category, setCategory] = useState("");
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  if (!canWrite && !canReview) return null;
  return (
    <form className="card space-y-2 p-4 text-sm" onSubmit={async (event) => {
      event.preventDefault();
      const result = await post("/api/v3/whitelist", { category, term, note });
      if (!result.ok) setMsg(result.message);
    }}>
      <h2 className="font-semibold">新增词条</h2>
      <div className="grid gap-2 md:grid-cols-3">
        <input className="field" value={category} onChange={(event) => setCategory(event.target.value)} placeholder="分类" required />
        <input className="field" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="词条" required />
        <input className="field" value={note} onChange={(event) => setNote(event.target.value)} placeholder="说明" />
      </div>
      {canWrite ? <button className="btn btn-primary" type="submit">提交双人复核</button> : <p className="text-xs text-muted">🔒 当前账号不能新增词条</p>}
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </form>
  );
}

export function SealActions({ contractId, canWrite, noteDefault }: { contractId: string; canWrite: boolean; noteDefault?: string }) {
  const [copies, setCopies] = useState(2);
  const [note, setNote] = useState(noteDefault || "");
  const [pages, setPages] = useState<{ page: number; qr: string; lock: string }[]>([]);
  const [msg, setMsg] = useState("");
  if (!canWrite) return <p className="mt-2 text-xs text-muted">🔒 当前账号只读，不能打印或登记用印</p>;
  return (
    <div className="mt-2 space-y-2">
      <label className="text-xs text-muted">份数 <input className="field mt-1" type="number" min={1} value={copies} onChange={(event) => setCopies(Number(event.target.value) || 1)} /></label>
      <button className="btn btn-primary" type="button" onClick={async () => {
        const res = await fetch(`/api/v3/seal/${contractId}/print`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ copies }) });
        const json = await res.json();
        if (!json.ok) { setMsg(explainError(json.error?.code, json.error?.message)); return; }
        setPages(json.data.pages || []);
        pushToast("ok", "已生成逐页二维码");
      }}>打印逐页二维码</button>
      {pages.length ? (
        <ul className="text-xs text-muted">{pages.map((page) => <li key={page.page}>第 {page.page} 页 · {page.qr} · 页锁 {page.lock}</li>)}</ul>
      ) : null}
      <textarea className="field" value={note} onChange={(event) => setNote(event.target.value)} placeholder="用印备注" />
      <button className="btn btn-ghost" type="button" onClick={async () => {
        const result = await post(`/api/v3/seal/${contractId}/register`, { note });
        if (!result.ok) setMsg(result.message);
      }}>登记用印</button>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </div>
  );
}

export function SignConfirm({ contractId }: { contractId: string }) {
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <form className="mt-2 space-y-2" onSubmit={async (event) => {
      event.preventDefault();
      const result = await post(`/api/v3/contracts/${contractId}/sign-confirm`, { note });
      if (!result.ok) setMsg(result.message);
    }}>
      <textarea className="field" value={note} onChange={(event) => setNote(event.target.value)} placeholder="签署回执" required />
      <button className="btn btn-primary" type="submit">确认签署</button>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </form>
  );
}

export function RollbackButton({ batchId }: { batchId: string }) {
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  if (!open) return <button className="btn btn-danger" type="button" onClick={() => setOpen(true)}>整批回滚</button>;
  return (
    <div className="mt-2 space-y-2">
      <textarea className="field" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="回滚理由，必填" />
      <button className="btn btn-danger" type="button" onClick={async () => {
        if (reason.trim().length < 2) { setMsg("请填写回滚理由"); return; }
        const result = await post(`/api/v3/import/batches/${batchId}/rollback`, { reason });
        if (!result.ok) setMsg(result.message);
      }}>确认回滚</button>
      {msg ? <p className="text-xs text-muted">{msg}</p> : null}
    </div>
  );
}

export function ContractSearch({ contracts, name, label }: { contracts: { id: string; name: string; contractNo: string }[]; name: string; label: string }) {
  const [q, setQ] = useState("");
  const [value, setValue] = useState(contracts[0]?.id || "");
  const matched = contracts.filter((contract) => !q || `${contract.name} ${contract.contractNo}`.includes(q)).slice(0, 30);
  return (
    <label className="block text-xs text-muted">
      {label}
      <input className="field mt-1" value={q} onChange={(event) => setQ(event.target.value)} placeholder="搜索名称或编号" />
      <select className="field mt-1" name={name} value={value} onChange={(event) => setValue(event.target.value)}>
        {matched.map((contract) => <option key={contract.id} value={contract.id}>{contract.contractNo} {contract.name}</option>)}
      </select>
    </label>
  );
}
