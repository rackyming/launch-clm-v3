"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const groups = [
  { title: "工作台", items: [["01", "M-01 工作台与待办中心"]] },
  { title: "合同", items: [["02", "M-02 合同智能发起"], ["03", "M-03 合同详情"], ["14", "M-14 台账检索借阅"]] },
  { title: "审查审批", items: [["04", "M-04 审查处置工作台"], ["05", "M-05 审批决策页"], ["06", "M-06 钉钉决策卡"]] },
  { title: "协商签署", items: [["07", "M-07 回传比对"], ["08", "M-08 对外清洁版"], ["09", "M-09 用印核验"], ["10", "M-10 回传归档"]] },
  { title: "履约", items: [["11", "M-11 履约收付"], ["12", "M-12 风险报告"], ["13", "M-13 相对方资信"]] },
  { title: "监控看板", items: [["15", "M-15 风险台账"], ["16", "M-16 经营效率"], ["17", "M-17 形式化监控"]] },
  { title: "规则", items: [["18", "M-18 规则库"], ["19", "M-19 规则学习"], ["20", "M-20 路由配置"], ["22", "M-22 白名单"]] },
  { title: "管理", items: [["21", "M-21 组织权限"], ["23", "M-23 历史导入"], ["24", "M-24 人员交接"], ["25", "M-25 运维监控"]] },
];

const tabs = [
  ["01", "工作台"],
  ["02", "合同"],
  ["04", "审查审批"],
  ["07", "协商签署"],
  ["11", "履约"],
  ["17", "监控看板"],
  ["18", "规则"],
  ["06", "移动端"],
];

export function SideNav() {
  const code = usePathname().match(/\/m\/(\d+)/)?.[1] || "01";
  return (
    <nav className="flex-1 overflow-auto px-2 pb-4">
      {groups.map((group) => (
        <div key={group.title} className="mb-3">
          <div className="px-2 py-1 text-[11px] tracking-wide text-slate-400">{group.title}</div>
          {group.items.map(([id, label]) => (
            <Link key={id} href={`/m/${id}`} className={`mb-0.5 block rounded-md px-2 py-1.5 text-[13px] ${code === id ? "bg-action text-white" : "text-slate-200 hover:bg-white/10"}`}>
              {label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function TopTabs() {
  const code = usePathname().match(/\/m\/(\d+)/)?.[1] || "01";
  return (
    <nav className="flex items-center gap-1 text-sm">
      {tabs.map(([id, label]) => (
        <Link key={id} href={`/m/${id}`} className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13px] ${code === id ? "font-semibold text-action" : "text-slate-600 hover:bg-slate-50"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
