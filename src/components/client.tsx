"use client";

import { useEffect, useState } from "react";

export function LogoutButton() {
  return (
    <button
      className="btn btn-ghost py-1.5"
      onClick={async () => {
        await fetch("/api/v3/auth/logout", { method: "POST" });
        location.href = "/login";
      }}
    >
      退出
    </button>
  );
}

export function CenterSwitch({ centers, current }: { centers: { code: string; name: string }[]; current: string }) {
  const currentName = centers.find((center) => center.code === current)?.name || current;
  if (centers.length < 2) return <span className="tag bg-blue-50 text-action">{currentName}</span>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-xs text-slate-400">中心</span>
      <select
        className="field !w-auto max-w-[220px] py-1.5"
        value={current}
        onChange={async (event) => {
          const res = await fetch("/api/v3/auth/switch-center", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ centerCode: event.target.value }),
          });
          const json = await res.json();
          if (!json.ok) {
            alert(json.error?.message || "无法切换中心");
            return;
          }
          location.reload();
        }}
      >
        {centers.map((center) => (
          <option key={center.code} value={center.code}>
            {center.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function RoleSwitch({ users, current }: { users: { id: string; name: string; roleCode: string; title: string }[]; current: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <select
        className="field !w-auto max-w-[min(280px,70vw)] py-1.5"
        value={current}
        onChange={async (event) => {
          await fetch("/api/v3/session/switch", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ userId: event.target.value }),
          });
          location.reload();
        }}
      >
        {users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.name} · {user.roleCode}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MultiCenterToggle({ enabled, envLocked }: { enabled: boolean; envLocked: boolean }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        className="btn btn-primary"
        disabled={envLocked || busy}
        onClick={async () => {
          setBusy(true);
          setMsg("");
          const res = await fetch("/api/v3/admin/system-config", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ multiCenterEnabled: !enabled }),
          });
          const json = await res.json();
          setBusy(false);
          if (!json.ok) {
            setMsg(`${json.error?.code || "ERR"} ${json.error?.message || "保存失败"}`);
            return;
          }
          location.reload();
        }}
      >
        {busy ? "保存中…" : enabled ? "关闭多中心登录" : "开启多中心登录"}
      </button>
      {envLocked ? <span className="text-xs text-slate-500">环境变量 MULTI_CENTER_ENABLED 已覆盖数据库，界面开关暂不改变运行值。</span> : null}
      {msg ? <span className="text-xs text-red-600">{msg}</span> : null}
    </div>
  );
}

export function PostButton({
  url,
  payload,
  label,
  tone = "primary",
  reload = true,
}: {
  url: string;
  payload?: Record<string, unknown>;
  label: string;
  tone?: "primary" | "ghost" | "danger";
  reload?: boolean;
}) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        className={`btn ${tone === "danger" ? "btn-danger" : tone === "ghost" ? "btn-ghost" : "btn-primary"}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload || {}) });
          const json = await res.json();
          setBusy(false);
          if (!json.ok) {
            setMsg(`${json.error?.code || "ERR"} ${json.error?.message || "失败"}`);
            return;
          }
          if (json.data?.needH5 && json.data?.h5) {
            location.href = json.data.h5;
            return;
          }
          setMsg("已完成");
          if (reload) location.reload();
        }}
      >
        {busy ? "处理中…" : label}
      </button>
      {msg ? <span className="max-w-[280px] text-xs text-red-600">{msg}</span> : null}
    </span>
  );
}

export function JsonForm({
  url,
  fields,
  submitLabel,
  tone = "primary",
}: {
  url: string;
  fields: { name: string; label: string; placeholder?: string; type?: string; value?: string; required?: boolean; readOnly?: boolean; options?: { value: string; label: string }[] }[];
  submitLabel: string;
  tone?: "primary" | "danger";
}) {
  const [msg, setMsg] = useState("");
  return (
    <form
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const payload: Record<string, unknown> = {};
        data.forEach((value, key) => {
          payload[key] = value;
        });
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
        const json = await res.json();
        if (!json.ok) {
          setMsg(`${json.error?.code} ${json.error?.message}`);
          return;
        }
        if (json.data?.needH5) {
          location.href = json.data.h5;
          return;
        }
        location.reload();
      }}
    >
      {fields.map((field) => (
        <label key={field.name} className="block text-xs text-slate-500">
          {field.label}
          {field.options ? (
            <select name={field.name} className="field mt-1" defaultValue={field.value}>
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              name={field.name}
              className="field mt-1"
              placeholder={field.placeholder}
              type={field.type || "text"}
              defaultValue={field.value}
              required={field.required !== false}
              readOnly={field.readOnly}
            />
          )}
        </label>
      ))}
      <button className={`btn ${tone === "danger" ? "btn-danger" : "btn-primary"}`} type="submit">
        {submitLabel}
      </button>
      {msg ? <div className="text-xs text-red-600">{msg}</div> : null}
    </form>
  );
}

export function ReadGate({
  contractId,
  taskId,
  initialMs,
  requiredMs,
  expandedInitial,
  children,
}: {
  contractId: string;
  taskId?: string;
  initialMs: number;
  requiredMs: number;
  expandedInitial: boolean;
  children?: React.ReactNode;
}) {
  const [ms, setMs] = useState(initialMs);
  const [expanded, setExpanded] = useState(expandedInitial);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!expanded) return;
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
        fetch(`/api/v3/contracts/${contractId}/read-session`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ taskId, deltaMs: delta, contextExpanded: true, foreground: true }),
        }).catch(() => undefined);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expanded, contractId, taskId]);
  const sec = Math.floor(ms / 1000);
  const need = Math.ceil(requiredMs / 1000);
  const ready = expanded && ms >= requiredMs;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-navy">K6 阅读计时 · 前台且背景展开才累计，切出页面即暂停</div>
        <div className={`font-mono text-sm font-semibold ${ready ? "text-emerald-600" : "text-red-600"}`}>
          {String(sec).padStart(2, "0")}s / {need}s {paused ? "· 已暂停" : ""}
        </div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100">
        <div className={`h-full ${ready ? "bg-emerald-500" : "bg-action"}`} style={{ width: `${Math.min(100, (ms / requiredMs) * 100)}%` }} />
      </div>
      {!expanded ? (
        <button
          className="btn btn-primary mt-3"
          onClick={async () => {
            setExpanded(true);
            await fetch(`/api/v3/contracts/${contractId}/read-session`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ taskId, deltaMs: 0, contextExpanded: true, foreground: true }),
            });
          }}
        >
          展开背景并开始计时
        </button>
      ) : (
        <div className="mt-2 text-xs text-slate-500">{ready ? "阅读门槛已满足。" : "未满最短阅读时长，同意按钮保持关闭。禁止批量处理。"}</div>
      )}
      {children}
    </div>
  );
}

export function FieldConfirm({ contractId, fields }: { contractId: string; fields: { key: string; label: string; value: string; confirmed: boolean; confidence: number; seq: number }[] }) {
  const [rows, setRows] = useState(fields);
  const [msg, setMsg] = useState("");
  const done = rows.filter((row) => row.confirmed).length;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
        <span>AI 自动抽取 18 项关键字段</span>
        <span>已确认 {done}/18</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded bg-slate-100">
        <div className="h-full bg-action" style={{ width: `${(done / 18) * 100}%` }} />
      </div>
      <div className="max-h-[640px] space-y-2 overflow-auto pr-1">
        {rows.map((row) => (
          <div key={row.key} className="rounded-lg border border-slate-100 px-3 py-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{String(row.seq).padStart(2, "0")} {row.label}</span>
              <span>置信度 {row.confidence.toFixed(2)}</span>
            </div>
            <input
              className="field mt-1"
              value={row.value}
              onChange={(event) => setRows((list) => list.map((item) => (item.key === row.key ? { ...item, value: event.target.value, confirmed: false } : item)))}
            />
            <div className="mt-1 flex gap-2">
              <button className="text-xs font-semibold text-action" onClick={() => setRows((list) => list.map((item) => (item.key === row.key ? { ...item, confirmed: true } : item)))}>
                {row.confirmed ? "已确认" : "确认"}
              </button>
              {!row.confirmed ? <span className="text-xs text-amber-600">待确认</span> : null}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <button
          className="btn btn-primary"
          onClick={async () => {
            const res = await fetch(`/api/v3/contracts/${contractId}/fields/confirm`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ fields: rows.map((row) => ({ key: row.key, value: row.value, confirmed: row.confirmed })) }),
            });
            const json = await res.json();
            setMsg(json.ok ? `已保存，待确认 ${json.data.pending} 项` : json.error?.message);
          }}
        >
          保存字段确认
        </button>
        <button
          className="btn btn-ghost"
          onClick={async () => {
            const res = await fetch(`/api/v3/contracts/${contractId}/submit`, { method: "POST" });
            const json = await res.json();
            if (!json.ok) {
              setMsg(`${json.error?.code} ${json.error?.message}`);
              return;
            }
            location.href = `/m/04?id=${contractId}`;
          }}
        >
          提交并预审
        </button>
      </div>
      {msg ? <div className="mt-2 text-xs text-slate-600">{msg}</div> : null}
    </div>
  );
}
