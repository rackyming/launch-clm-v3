"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavGroup = { title: string; items: { id: string; label: string; badge?: number }[] };
export type NavTab = { id: string; label: string };

export function SideNav({ groups, visibleCount, total }: { groups: NavGroup[]; visibleCount: number; total: number }) {
  const code = usePathname().match(/\/m\/(\d+)/)?.[1] || "01";
  return (
    <nav className="flex max-w-full gap-1 overflow-x-auto px-2 pb-2 min-[861px]:block min-[861px]:flex-1 min-[861px]:overflow-y-auto min-[861px]:overflow-x-hidden min-[861px]:pb-4">
      {groups.map((group) => (
        <div key={group.title} className="flex shrink-0 items-center gap-1 min-[861px]:mb-3 min-[861px]:block">
          <div className="hidden px-3 py-1 text-[11px] tracking-wide text-sidebar-title min-[861px]:block">{group.title}</div>
          {group.items.map((item) => {
            const active = code === item.id;
            return (
              <Link
                key={item.id}
                href={`/m/${item.id}`}
                className={`mb-0.5 flex items-center justify-between gap-2 whitespace-nowrap border-l-[3px] px-2 py-1.5 text-[13px] ${active ? "border-brand bg-sidebar-active font-semibold text-white" : "border-transparent text-sidebar-text hover:bg-sidebar-hover"}`}
              >
                <span>{item.label}</span>
                {item.badge ? <span className="rounded-full bg-warn px-1.5 text-[10px] text-white">{item.badge}</span> : null}
              </Link>
            );
          })}
        </div>
      ))}
      <div className="mt-3 hidden px-3 text-[11px] leading-5 text-sidebar-title min-[861px]:block">
        可见模块 {visibleCount}/{total}
        <div>已隐藏 {total - visibleCount} 个无权限模块</div>
      </div>
    </nav>
  );
}

export function TopTabs({ tabs }: { tabs: NavTab[] }) {
  const code = usePathname().match(/\/m\/(\d+)/)?.[1] || "01";
  return (
    <nav className="flex min-w-0 max-w-full flex-1 items-center gap-1 overflow-x-auto text-sm">
      {tabs.map((tab) => (
        <Link key={tab.label} href={`/m/${tab.id}`} className={`whitespace-nowrap border-b-2 px-2.5 py-1.5 text-[13px] ${code === tab.id ? "border-brand font-semibold text-ink" : "border-transparent text-muted hover:text-ink"}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
