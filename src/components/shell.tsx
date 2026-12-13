import { ThemeToggle } from "./theme-toggle";
import { CenterSwitch, LogoutButton, RoleSwitch } from "./client";
import { SideNav, TopTabs, type NavGroup, type NavTab } from "./nav";

export function Shell({
  user,
  users,
  demo,
  center,
  centers,
  multiCenter = false,
  menu,
  children,
}: {
  user: { id: string; name: string; roleCode: string; title: string; department?: { name: string } | null; accountKind?: string } | null;
  users: { id: string; name: string; roleCode: string; title: string }[];
  demo: boolean;
  center: { code: string; name: string; brandTitle?: string; brandSubtitle?: string } | null;
  centers: { code: string; name: string }[];
  multiCenter?: boolean;
  menu: { groups: NavGroup[]; tabs: NavTab[]; visibleCount: number; total: number };
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen min-w-0 flex-col min-[861px]:flex-row">
      <aside className="sticky top-0 z-30 flex w-full max-w-full shrink-0 flex-col bg-navy text-slate-200 min-[861px]:h-screen min-[861px]:w-[232px]">
        <div className="flex items-center gap-2 px-4 py-3 min-[861px]:py-4">
          <div className="grid h-8 w-8 place-items-center rounded-full bg-brand text-sm font-bold text-white">元</div>
          <div>
            <div className="text-sm font-semibold text-white">{center?.brandTitle || "元征合同风控"}</div>
            <div className="text-[11px] text-slate-400">{center?.brandSubtitle || "全流程 AI 风险管控 · V3.0"}</div>
          </div>
        </div>
        <SideNav groups={menu.groups} visibleCount={menu.visibleCount} total={menu.total} />
      </aside>
      <div className="min-w-0 w-full flex-1">
        <header className="sticky top-0 z-20 flex min-h-14 w-full min-w-0 flex-wrap items-center gap-2 border-b border-line bg-[var(--card)] px-3 py-2 min-[861px]:gap-4 min-[861px]:px-5">
          <TopTabs tabs={menu.tabs} />
          <form action="/m/14" className="min-w-0 max-w-full min-[861px]:ml-auto">
            <input name="q" placeholder="搜索合同名称 / 编号 / 相对方" className="field w-full max-w-52 py-1.5" />
          </form>
          {multiCenter && center ? <CenterSwitch centers={centers.length ? centers : [center]} current={center.code} /> : null}
          <ThemeToggle />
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
        <main className="min-w-0 p-3 min-[861px]:p-4">{children}</main>
      </div>
    </div>
  );
}
