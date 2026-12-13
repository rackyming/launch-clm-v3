import { JsonForm, PostButton } from "@/components/client";
import { ROLES } from "@/domain/catalog";
import { getCenterAdminPanel } from "@/server/center-admin";

export async function CenterAdminSection({ userId }: { userId: string }) {
  const panel = await getCenterAdminPanel(userId);
  const roleOptions = (panel.whitelist.length ? panel.whitelist : ROLES.map((role) => role.code)).map((code) => ({
    value: code,
    label: ROLES.find((role) => role.code === code)?.name || code,
  }));
  return (
    <div className="space-y-3">
      <section className="card p-4 text-sm">
        <div className="font-semibold">登录中心</div>
        <p className="mt-1 text-slate-500">
          {panel.current ? `${panel.current.brandTitle} · ${panel.current.code}` : "当前未绑定中心。演示模式不带中心 Cookie 时仍可查看全部组织，生产会话会限定在登录中心。"}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {panel.centers.map((center) => (
            <a key={center.id} className="tag bg-blue-50 text-action" href={`/c/${center.code}/login`}>
              {center.name}
            </a>
          ))}
        </div>
      </section>
      {panel.current ? (
        <section className="card p-4 text-sm">
          <div className="font-semibold">角色映射</div>
          <div className="mt-2 grid grid-cols-2 gap-1 text-xs text-slate-600">
            {panel.current.roleMaps.map((row) => (
              <div key={row.id}>{row.roleCode} {row.displayName} · {row.dataBoundary}</div>
            ))}
          </div>
        </section>
      ) : null}
      <section className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <tbody>
            {panel.users.map((user) => (
              <tr key={user.id} className="border-t">
                <td className="px-3 py-1">{user.roleCode}</td>
                <td>{user.name}</td>
                <td>{user.title}</td>
                <td>{user.department?.name}</td>
                <td className="text-xs text-slate-400">{user.accountKind === "USER" ? user.email : user.accountKind}</td>
                {panel.canManage && user.accountKind === "USER" ? (
                  <td className="px-3 py-1 text-right">
                    <PostButton url="/api/v3/admin/center/users/status" payload={{ userId: user.id, active: user.active ? "false" : "true" }} label={user.active ? "停用" : "启用"} tone="ghost" />
                  </td>
                ) : <td />}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {panel.canManage ? (
        <div className="grid grid-cols-2 gap-3">
          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">新增本中心用户</div>
            <JsonForm
              url="/api/v3/admin/center/users"
              submitLabel="创建"
              fields={[
                { name: "name", label: "姓名" },
                { name: "email", label: "邮箱" },
                { name: "title", label: "职务" },
                { name: "departmentId", label: "部门 ID", placeholder: "d-south-sales" },
                { name: "password", label: "初始密码", type: "password" },
                { name: "roleCode", label: "角色", options: roleOptions },
              ]}
            />
          </section>
          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">分配角色</div>
            <JsonForm
              url="/api/v3/admin/center/users/role"
              submitLabel="保存角色"
              fields={[
                { name: "userId", label: "用户 ID" },
                { name: "roleCode", label: "角色", options: roleOptions },
              ]}
            />
          </section>
          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">重置密码</div>
            <JsonForm
              url="/api/v3/admin/center/users/password"
              submitLabel="重置并吊销会话"
              fields={[
                { name: "userId", label: "用户 ID" },
                { name: "password", label: "新密码", type: "password" },
              ]}
            />
          </section>
          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">跨中心授权</div>
            <p className="mb-2 text-xs text-slate-500">只能把访问权授到当前中心。READ 仅可查看，SWITCH 进入后按角色办理。</p>
            <JsonForm
              url="/api/v3/admin/center/access"
              submitLabel="授予"
              fields={[
                { name: "email", label: "用户邮箱" },
                { name: "scope", label: "范围", options: [{ value: "READ", label: "READ 查看" }, { value: "SWITCH", label: "SWITCH 进入办理" }] },
                { name: "reason", label: "原因" },
              ]}
            />
          </section>
        </div>
      ) : null}
      {panel.grants.length ? (
        <section className="card p-4 text-sm">
          <div className="mb-2 font-semibold">本中心跨中心授权</div>
          {panel.grants.map((grant) => (
            <div key={grant.id} className="flex items-center justify-between border-t py-1">
              <span>{grant.name} · {grant.email} · {grant.scope} · {grant.active ? "有效" : "已撤销"}</span>
              {panel.canManage && grant.active ? <PostButton url="/api/v3/admin/center/access/revoke" payload={{ accessId: grant.id }} label="撤销" tone="ghost" /> : null}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
