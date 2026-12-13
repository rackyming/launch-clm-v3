"use client";

import { useState } from "react";

export function LoginForm({
  centers,
  fixedCode,
  multiCenter = false,
  title,
  subtitle,
  hint,
  demo = false,
}: {
  centers: { code: string; name: string; brandTitle: string; brandSubtitle: string }[];
  fixedCode?: string;
  multiCenter?: boolean;
  title: string;
  subtitle: string;
  hint?: string;
  demo?: boolean;
}) {
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [centerCode, setCenterCode] = useState(fixedCode || centers[0]?.code || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const showCenters = multiCenter && !fixedCode;

  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4">
      <form
        className="card w-full max-w-md p-6"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          const res = await fetch("/api/v3/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              account,
              password,
              ...(multiCenter || fixedCode ? { centerCode: fixedCode || centerCode } : {}),
            }),
          });
          const json = await res.json();
          setBusy(false);
          if (!json.ok) {
            setError(`${json.error?.code || "ERR"} ${json.error?.message || "登录失败"}`);
            return;
          }
          const next = new URLSearchParams(location.search).get("next") || "/m/01";
          location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/m/01";
        }}
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-brand text-sm font-bold text-white">元</div>
          <div>
            <h1 className="text-lg font-semibold text-navy">{title}</h1>
            <p className="text-xs text-slate-500">{subtitle}</p>
            {demo ? <p className="text-xs font-semibold text-warn">演示环境 · 必须登录后才能切换身份，不会默认放行</p> : null}
          </div>
        </div>
        {showCenters ? (
          <label className="mb-3 block text-xs text-slate-500">
            组织中心
            <select className="field mt-1" value={centerCode} onChange={(event) => setCenterCode(event.target.value)}>
              {centers.map((center) => (
                <option key={center.code} value={center.code}>
                  {center.name}（{center.code}）
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="mb-3 block text-xs text-slate-500">
          邮箱
          <input className="field mt-1" type="email" autoComplete="username" value={account} onChange={(event) => setAccount(event.target.value)} required />
        </label>
        <label className="mb-4 block text-xs text-slate-500">
          密码
          <input className="field mt-1" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        {error ? <p className="mb-3 text-sm text-red-600">{error}</p> : null}
        <button className="btn btn-primary w-full" disabled={busy || (multiCenter && !centers.length)} type="submit">
          {busy ? "登录中…" : "登录"}
        </button>
        {hint ? <p className="mt-3 text-xs text-slate-400">{hint}</p> : null}
        {showCenters && centers.length ? (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {centers.map((center) => (
              <a key={center.code} className="text-action" href={`/c/${center.code}/login`}>
                {center.name}独立入口
              </a>
            ))}
          </div>
        ) : null}
        {fixedCode ? (
          <a className="mt-4 block text-xs text-action" href="/login">
            返回中心选择
          </a>
        ) : null}
      </form>
    </div>
  );
}
