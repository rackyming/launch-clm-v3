"use client";

import { useState } from "react";
import { ACL_VERBS, APP_MODULES, cellLocked, defaultAclMatrix, visibleModuleCodes, type AclMatrix, type Verb } from "@/domain/acl-matrix";
import { NAV_GROUPS } from "@/domain/menu-model";
import { roleName } from "@/domain/catalog";

const VERB_ON: Record<Verb, string> = {
  read: "bg-blue-600 text-white",
  write: "bg-violet-600 text-white",
  review: "bg-amber-500 text-white",
  approve: "bg-red-600 text-white",
  config: "bg-navy text-white",
};

export function AclMatrix({
  initial,
  initialRole,
  canEdit,
  variant,
  role,
  onRoleChange,
  version = 0,
}: {
  initial: AclMatrix;
  initialRole: string;
  canEdit: boolean;
  variant: "visual" | "table";
  role?: string;
  onRoleChange?: (role: string) => void;
  version?: number;
}) {
  const [grid, setGrid] = useState(initial);
  const [innerRole, setInnerRole] = useState(initialRole);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [baseVersion, setBaseVersion] = useState(version);
  const selected = role || innerRole;
  const lockedRole = selected === "ROLE-11" || selected === "ROLE-12";

  function selectRole(next: string) {
    setInnerRole(next);
    onRoleChange?.(next);
  }

  function toggle(moduleCode: string, verb: Verb) {
    if (!canEdit || cellLocked(selected, verb) || busy) return;
    const next: AclMatrix = JSON.parse(JSON.stringify(grid));
    if (!next[selected]?.[moduleCode]) return;
    next[selected][moduleCode][verb] = !next[selected][moduleCode][verb];
    setGrid(next);
    setMsg("有未保存变更");
  }

  async function save() {
    setBusy(true);
    const res = await fetch("/api/v3/admin/acl-matrix", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ matrix: grid, reason, baseVersion }),
    });
    const json = await res.json();
    setBusy(false);
    if (!json.ok) {
      setMsg(json.error?.message || "保存失败");
      return;
    }
    setGrid(json.data.matrix);
    setBaseVersion(json.data.version);
    setMsg("已保存");
  }

  const preview = visibleModuleCodes(grid, selected, selected === "SUPER_ADMIN" || selected === "CENTER_ADMIN" ? selected : "USER");
  const previewLabels = NAV_GROUPS.flatMap((group) => group.items).filter((item) => preview.includes(item.code));

  const roleOptions = Object.keys(grid);

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-navy">模块权限矩阵</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
            每一行是一个模块，五列依次是读、写、审、批、配。蓝色读、紫色写、琥珀色审、红色批、墨色配。ROLE-11 与 ROLE-12 的审、批格子锁死，避免把配置权配成业务审批。合同正文和金额仍按数据范围裁剪，矩阵打不开越权阅读。
          </p>
        </div>
        {variant === "table" ? (
          <label className="text-xs text-slate-500">
            角色
            <select className="field mt-1 !w-auto" value={selected} onChange={(event) => selectRole(event.target.value)}>
              {roleOptions.map((code) => (
                <option key={code} value={code}>{roleName(code)} {code}</option>
              ))}
            </select>
          </label>
        ) : (
          <div className="text-sm font-semibold text-navy">{roleName(selected)} · {selected}</div>
        )}
      </div>
      {lockedRole ? <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">这个角色的「审」「批」已上锁。配置管理员和运维管理员不能产生业务审批结论。</p> : null}
      {!canEdit ? <p className="mb-3 text-xs text-slate-400">当前账号只能查看。写入矩阵需要 ROLE-11。</p> : null}
      {variant === "visual" ? (
        <div className="max-h-[640px] min-w-0 overflow-auto">
          <div className="grid grid-cols-[minmax(148px,1.4fr)_repeat(5,64px)] items-center gap-2 px-1 pb-2 text-xs font-semibold text-slate-500">
            <div>模块</div>
            {ACL_VERBS.map((verb) => <div key={verb.key} className="text-center">{verb.label}</div>)}
          </div>
          {APP_MODULES.map((mod) => (
            <div key={mod.code} className="grid grid-cols-[minmax(148px,1.4fr)_repeat(5,64px)] items-center gap-2 border-t border-slate-100 py-1.5">
              <div>
                <div className="text-sm font-medium text-navy">{mod.code}</div>
                <div className="text-xs text-slate-400">{mod.name}</div>
              </div>
              {ACL_VERBS.map((verb) => {
                const locked = cellLocked(selected, verb.key);
                const on = !locked && !!grid[selected]?.[mod.code]?.[verb.key];
                return (
                  <button
                    key={verb.key}
                    type="button"
                    aria-pressed={on}
                    disabled={locked || !canEdit || busy}
                    title={locked ? "ROLE-11 / ROLE-12 的审与批已锁定" : canEdit ? `切换${mod.code}的${verb.label}` : "只读"}
                    className={`h-8 rounded-md text-xs font-bold ${locked ? "cursor-not-allowed bg-slate-100 text-slate-400" : on ? VERB_ON[verb.key] : "border border-slate-200 bg-white text-slate-400"} ${initial[selected]?.[mod.code]?.[verb.key] !== grid[selected]?.[mod.code]?.[verb.key] ? "ring-2 ring-brand" : ""}`}
                    onClick={() => toggle(mod.code, verb.key)}
                  >
                    {locked ? "锁定" : verb.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="max-h-[640px] min-w-0 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-2 py-1.5 font-medium">模块</th>
                {ACL_VERBS.map((verb) => <th key={verb.key} className="px-2 py-1.5 font-medium">{verb.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {APP_MODULES.map((mod) => (
                <tr key={mod.code} className="border-t border-slate-100">
                  <td className="px-2 py-1">{mod.code} {mod.name}</td>
                  {ACL_VERBS.map((verb) => {
                    const locked = cellLocked(selected, verb.key);
                    const on = !locked && !!grid[selected]?.[mod.code]?.[verb.key];
                    return (
                      <td key={verb.key} className="px-2 py-1">
                        {locked ? (
                          <span className="text-slate-400">锁定</span>
                        ) : (
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={!canEdit || busy}
                            aria-label={`${selected} ${mod.code} ${verb.label}`}
                            onChange={() => toggle(mod.code, verb.key)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit ? (
        <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_240px]">
          <div>
            <label className="text-xs text-muted">变更原因（5–200 字）</label>
            <input className="field mt-1" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="例如：授予法务审查人履约模块读取权" />
            <div className="mt-2 flex gap-2">
              <button className="btn btn-primary" type="button" disabled={busy || reason.trim().length < 5} onClick={save}>保存变更</button>
              <button className="btn btn-ghost" type="button" onClick={() => { setGrid(defaultAclMatrix()); setMsg("已恢复默认，尚未保存"); }}>恢复默认</button>
            </div>
          </div>
          <aside className="rounded-lg bg-navy p-3 text-xs text-sidebar-text">
            <div className="mb-1 font-semibold text-white">菜单实时预览 · {previewLabels.length}/25</div>
            {previewLabels.map((item) => <div key={item.code}>{item.label}</div>)}
          </aside>
        </div>
      ) : null}
      {msg ? <p className="mt-2 text-xs text-slate-500">{msg}</p> : null}
    </section>
  );
}
