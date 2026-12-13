"use client";

import { useState } from "react";
import { DEPT_ROLE_CODES, GOVERNANCE_ROLE_CODES, PUBLIC_ROLE_GROUPS, type AclMatrix } from "@/domain/acl-matrix";
import { roleName } from "@/domain/catalog";
import { AclMatrix as Matrix } from "./acl-matrix";
import { Avatar } from "./avatar";
import { PostButton } from "./client";

type Member = { id: string; name: string; title: string; roleCode: string };

type DeptCard = {
  id: string;
  name: string;
  mode: "oa" | "manual";
  members: Member[];
};

export function OrgBoard({
  departments,
  users,
  matrix,
  actorRole,
  canEditMatrix,
  canEditDept,
  syncSummary,
  matrixVersion = 0,
}: {
  departments: DeptCard[];
  users: Member[];
  matrix: AclMatrix;
  actorRole: string;
  canEditMatrix: boolean;
  canEditDept: boolean;
  syncSummary: string;
  matrixVersion?: number;
}) {
  const [role, setRole] = useState(actorRole && actorRole !== "NONE" ? actorRole : "ROLE-01");
  const [deptModes, setDeptModes] = useState<Record<string, "oa" | "manual">>(
    Object.fromEntries(departments.map((dept) => [dept.id, dept.mode])),
  );
  const [deptMsg, setDeptMsg] = useState("");

  async function setDeptMode(departmentId: string, mode: "oa" | "manual") {
    if (!canEditDept) return;
    const previous = deptModes[departmentId] || "oa";
    setDeptModes((current) => ({ ...current, [departmentId]: mode }));
    const res = await fetch("/api/v3/admin/dept-mode", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ departmentId, mode }),
    });
    const json = await res.json();
    if (!json.ok) {
      setDeptModes((current) => ({ ...current, [departmentId]: previous }));
      setDeptMsg(json.error?.message || "保存失败");
      return;
    }
    setDeptMsg(mode === "oa" ? "已改回 OA 同步" : "已改为手工维护，下次同步不会覆盖该部门");
  }

  const pools = PUBLIC_ROLE_GROUPS.map((group) => ({
    ...group,
    members: users.filter((user) => group.roles.includes(user.roleCode)),
  }));
  const governance = GOVERNANCE_ROLE_CODES.map((code) => ({
    code,
    name: roleName(code),
    members: users.filter((user) => user.roleCode === code),
  }));

  return (
    <div className="space-y-4">
      <section>
        <h2 className="mb-2 text-sm font-semibold text-navy">部门角色</h2>
        <p className="mb-3 text-xs leading-5 text-slate-500">经办、业务负责和会签挂在部门上。每张卡片可以在 OA 同步和手工维护之间切换。手工维护的部门会在下次 HR 同步记录里标明未覆盖。</p>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {departments.map((dept) => {
            const mode = deptModes[dept.id] || "oa";
            const members = dept.members.filter((member) => (DEPT_ROLE_CODES as readonly string[]).includes(member.roleCode));
            return (
              <article key={dept.id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-action">部门角色</div>
                    <h3 className="text-base font-semibold text-navy">{dept.name}</h3>
                  </div>
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="group" aria-label={`${dept.name}维护方式`}>
                    <button type="button" disabled={!canEditDept} className={`rounded-md px-2 py-1 ${mode === "oa" ? "bg-white text-navy shadow-sm" : "text-slate-500"}`} onClick={() => setDeptMode(dept.id, "oa")}>OA 同步</button>
                    <button type="button" disabled={!canEditDept} className={`rounded-md px-2 py-1 ${mode === "manual" ? "bg-white text-navy shadow-sm" : "text-slate-500"}`} onClick={() => setDeptMode(dept.id, "manual")}>手工维护</button>
                  </div>
                </div>
                {mode === "oa" ? (
                  <p className="mt-2 text-xs leading-5 text-slate-500">成员以 OA / HR 同步结果为准。{syncSummary || "还没有同步记录。"}</p>
                ) : (
                  <p className="mt-2 text-xs leading-5 text-slate-500">本部门名册改为手工维护。下次 HR 同步会跳过覆盖，并在同步摘要里写明。</p>
                )}
                <ul className="mt-3 flex flex-wrap gap-2">
                  {members.map((member) => (
                    <li key={member.id}>
                      <button type="button" className={`flex items-center gap-2 rounded-full border px-2 py-1 text-left ${role === member.roleCode ? "border-action bg-brand-tint" : "border-slate-200"}`} onClick={() => setRole(member.roleCode)}>
                        <Avatar name={member.name} size={28} />
                        <span>
                          <span className="block text-sm font-medium">{member.name}</span>
                          <span className="block text-[11px] text-slate-400">{member.title} · {roleName(member.roleCode)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {mode === "oa" && canEditDept ? (
                  <div className="mt-3"><PostButton url="/api/v3/admin/hr-sync" label="执行 HR 组织同步" tone="ghost" /></div>
                ) : null}
              </article>
            );
          })}
        </div>
        {deptMsg ? <p className="mt-2 text-xs text-slate-500">{deptMsg}</p> : null}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-navy">6 组公共固定角色</h2>
        <p className="mb-3 text-xs text-slate-500">这些角色不跟单个业务部门走。点头像或卡片，下面的矩阵就切到该角色。</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {pools.map((pool) => (
            <article key={pool.id} className={`card p-4 ${pool.roles.includes(role) ? "ring-2 ring-blue-200" : ""}`}>
              <button type="button" className="text-left" onClick={() => setRole(pool.roles[0])}>
                <div className="text-[11px] font-semibold text-action">公共固定角色</div>
                <h3 className="text-base font-semibold text-navy">{pool.name}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{pool.blurb}</p>
              </button>
              <div className="mt-3 flex flex-wrap gap-2">
                {pool.members.length ? pool.members.map((member) => (
                  <button key={member.id} type="button" className={`flex items-center gap-2 rounded-full border px-2 py-1 ${role === member.roleCode ? "border-action" : "border-transparent bg-slate-50"}`} onClick={() => setRole(member.roleCode)}>
                    <Avatar name={member.name} size={28} />
                    <span className="text-left">
                      <span className="block text-xs font-semibold">{member.name}</span>
                      <span className="block text-[11px] text-slate-400">{member.title}</span>
                    </span>
                  </button>
                )) : <span className="text-xs text-slate-400">暂无成员</span>}
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="card p-4">
        <h2 className="text-sm font-semibold text-navy">治理角色</h2>
        <p className="mb-3 text-xs text-slate-500">审计只读。配置和运维可以进矩阵，但审、批两列保持锁定。</p>
        <div className="flex flex-wrap gap-2">
          {governance.map((item) => (
            <button key={item.code} type="button" className={`rounded-xl border px-3 py-2 text-left ${role === item.code ? "border-action bg-brand-tint" : "border-slate-200"}`} onClick={() => setRole(item.code)}>
              <div className="text-sm font-semibold">{item.name}</div>
              <div className="mt-1 flex -space-x-1">
                {item.members.map((member) => <Avatar key={member.id} name={member.name} size={24} />)}
              </div>
            </button>
          ))}
        </div>
      </section>
      <Matrix initial={matrix} initialRole={role} canEdit={canEditMatrix} variant="visual" role={role} onRoleChange={setRole} version={matrixVersion} />
    </div>
  );
}
