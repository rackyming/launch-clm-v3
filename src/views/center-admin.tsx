import { JsonForm, MultiCenterToggle, PostButton } from "@/components/client";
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
        <div className="font-semibold">多中心登录</div>
        <p className="mt-1 text-slate-500">
          当前{panel.config.multiCenterEnabled ? "已开启" : "已关闭（默认）"}。关闭时登录页只保留邮箱和密码，`/c/中心/login` 会回到 `/login`，会话与新数据归属默认中心 {panel.config.defaultCenterCode}，不拦截跨中心访问。角色、金额脱敏和审批红线仍然生效。
        </p>
        {panel.config.envOverride ? <p className="mt-1 text-xs text-amber-700">运行值来自环境变量 MULTI_CENTER_ENABLED，与库中保存值{panel.config.storedMultiCenterEnabled ? "开启" : "关闭"}可以不同。</p> : null}
        <div className="mt-3">
          {panel.canConfigure ? (
            <MultiCenterToggle enabled={panel.config.storedMultiCenterEnabled} envLocked={panel.config.envOverride} />
          ) : (
            <p className="text-xs text-slate-500">仅超级管理员或业务配置管理员（ROLE-11）可以修改系统配置和中心目录。</p>
          )}
        </div>
        {panel.canConfigure ? (
          <div className="mt-3 max-w-md">
            <div className="mb-2 text-xs font-semibold text-slate-600">默认中心标识</div>
            <JsonForm
              url="/api/v3/admin/system-config"
              submitLabel="保存默认中心"
              fields={[{ name: "defaultCenterCode", label: "default_center_code", value: panel.config.defaultCenterCode }]}
            />
          </div>
        ) : null}
      </section>
      <section className="card p-4 text-sm">
        <div className="font-semibold">登录中心</div>
        <p className="mt-1 text-slate-500">
          {panel.current ? `${panel.current.brandTitle} · ${panel.current.code}` : "当前未绑定中心。"}
          {panel.multiCenter ? " 已启用的中心来自数据库，可从独立入口登录。" : " 单中心模式下不展示中心切换，也不提供独立入口。"}
        </p>
        {panel.multiCenter ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {panel.centers.map((center) => (
              <a key={center.id} className="tag bg-blue-50 text-action" href={`/c/${center.code}/login`}>
                {center.name}
              </a>
            ))}
          </div>
        ) : null}
      </section>
      {panel.canConfigure ? (
        <section className="card space-y-3 p-4">
          <div className="text-sm font-semibold">中心目录</div>
          <p className="text-xs text-slate-500">新增、改名、改标识和品牌文案、启用或停用。没有合同、用户、会话或授权的中心可以删除；已有关联的中心只会停用。默认中心不能删除或停用。</p>
          <div className="max-w-xl">
            <div className="mb-2 text-sm font-semibold">新增中心</div>
            <JsonForm
              url="/api/v3/admin/centers"
              submitLabel="创建"
              fields={[
                { name: "code", label: "标识", placeholder: "east" },
                { name: "name", label: "名称" },
                { name: "brandTitle", label: "品牌标题" },
                { name: "brandSubtitle", label: "品牌副标题", required: false },
              ]}
            />
          </div>
          <div className="grid gap-3">
            {panel.catalog.map((center) => (
              <div key={center.id} className="rounded-md border border-line p-3">
                <div className="mb-2 text-sm font-semibold">
                  {center.name} · {center.code}
                  {center.isDefault ? " · 默认中心" : ""}
                  {center.active ? "" : " · 已停用"}
                </div>
                <p className="mb-2 text-xs text-slate-500">合同 {center.contracts} · 归属用户 {center.homeUsers} · 会话 {center.sessions} · 授权 {center.accesses}</p>
                <JsonForm
                  url="/api/v3/admin/centers/update"
                  submitLabel="保存中心"
                  fields={[
                    { name: "centerId", label: "中心 ID", value: center.id, readOnly: true },
                    { name: "code", label: "标识", value: center.code },
                    { name: "name", label: "名称", value: center.name },
                    { name: "brandTitle", label: "品牌标题", value: center.brandTitle },
                    { name: "brandSubtitle", label: "品牌副标题", value: center.brandSubtitle, required: false },
                    {
                      name: "active",
                      label: "状态",
                      value: center.active ? "true" : "false",
                      options: [
                        { value: "true", label: "启用" },
                        { value: "false", label: "停用" },
                      ],
                    },
                  ]}
                />
                {center.isDefault ? (
                  <p className="mt-2 text-xs text-slate-500">默认中心不可删除或停用。</p>
                ) : (
                  <div className="mt-2">
                    <PostButton
                      url="/api/v3/admin/centers/delete"
                      payload={{ centerId: center.id }}
                      label={center.contracts || center.homeUsers || center.sessions || center.accesses || center.adminScopes ? "安全停用" : "删除"}
                      tone="danger"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}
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
                { name: "departmentId", label: "部门 ID", placeholder: "部门 ID" },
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
          {panel.multiCenter ? (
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
          ) : null}
        </div>
      ) : null}
      {panel.multiCenter && panel.grants.length ? (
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
