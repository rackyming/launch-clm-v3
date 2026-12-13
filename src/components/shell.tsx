import { CenterSwitch, LogoutButton, RoleSwitch } from "./client";
import { SideNav, TopTabs } from "./nav";

export function Shell({
  user,
  users,
  demo,
  center,
  centers,
  multiCenter = false,
  children,
}: {
  user: { id: string; name: string; roleCode: string; title: string; department?: { name: string } | null; accountKind?: string } | null;
  users: { id: string; name: string; roleCode: string; title: string }[];
  demo: boolean;
  center: { code: string; name: string; brandTitle?: string; brandSubtitle?: string } | null;
  centers: { code: string; name: string }[];
  multiCenter?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-[232px] shrink-0 flex-col bg-navy text-slate-200">
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="grid h-8 w-8 place-items-center rounded-full bg-white text-sm font-bold text-navy">元</div>
          <div>
            <div className="text-sm font-semibold text-white">{center?.brandTitle || "元征合同风控"}</div>
            <div className="text-[11px] text-slate-400">{center?.brandSubtitle || "全流程 AI 风险管控 · V3.0"}</div>
          </div>
        </div>
        <SideNav />
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-4 border-b border-line bg-white px-5">
          <TopTabs />
          <form action="/m/14" className="ml-auto">
            <input name="q" placeholder="搜索合同名称 / 编号 / 相对方" className="field w-52 py-1.5" />
          </form>
          {multiCenter && center ? <CenterSwitch centers={centers.length ? centers : [center]} current={center.code} /> : null}
          {demo ? <RoleSwitch users={users} current={user?.id || "user-li"} /> : <LogoutButton />}
          <div className="text-right text-xs leading-4">
            <div className="font-semibold text-ink">{user?.name}</div>
            <div className="text-slate-400">
              {user?.roleCode}
              {user?.accountKind && user.accountKind !== "USER" ? ` · ${user.accountKind === "SUPER_ADMIN" ? "超管" : "中心管理员"}` : ""}
              {user?.department?.name ? ` · ${user.department.name}` : ""}
            </div>
          </div>
        </header>
        <main className="p-4">{children}</main>
      </div>
    </div>
  );
}
