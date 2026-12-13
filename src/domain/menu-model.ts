export const NAV_GROUPS: { title: string; items: { id: string; code: string; label: string }[] }[] = [
  { title: "工作台", items: [{ id: "01", code: "M-01", label: "M-01 工作台与待办中心" }] },
  {
    title: "合同",
    items: [
      { id: "02", code: "M-02", label: "M-02 合同智能发起" },
      { id: "03", code: "M-03", label: "M-03 合同详情" },
      { id: "14", code: "M-14", label: "M-14 台账检索借阅" },
    ],
  },
  {
    title: "审查审批",
    items: [
      { id: "04", code: "M-04", label: "M-04 审查处置工作台" },
      { id: "05", code: "M-05", label: "M-05 审批决策" },
      { id: "06", code: "M-06", label: "M-06 钉钉决策卡" },
    ],
  },
  {
    title: "协商签署",
    items: [
      { id: "07", code: "M-07", label: "M-07 回传比对" },
      { id: "08", code: "M-08", label: "M-08 对外清洁版" },
      { id: "09", code: "M-09", label: "M-09 用印核验" },
      { id: "10", code: "M-10", label: "M-10 回传归档" },
    ],
  },
  {
    title: "履约",
    items: [
      { id: "11", code: "M-11", label: "M-11 履约收付" },
      { id: "12", code: "M-12", label: "M-12 风险报告" },
      { id: "13", code: "M-13", label: "M-13 相对方资信" },
    ],
  },
  {
    title: "监控看板",
    items: [
      { id: "15", code: "M-15", label: "M-15 风险台账" },
      { id: "16", code: "M-16", label: "M-16 经营效率" },
      { id: "17", code: "M-17", label: "M-17 形式化监控" },
    ],
  },
  {
    title: "规则",
    items: [
      { id: "18", code: "M-18", label: "M-18 规则库" },
      { id: "19", code: "M-19", label: "M-19 规则学习" },
      { id: "20", code: "M-20", label: "M-20 路由配置" },
      { id: "22", code: "M-22", label: "M-22 白名单字典" },
    ],
  },
  {
    title: "管理",
    items: [
      { id: "21", code: "M-21", label: "M-21 组织权限" },
      { id: "23", code: "M-23", label: "M-23 历史导入" },
      { id: "24", code: "M-24", label: "M-24 人员交接" },
      { id: "25", code: "M-25", label: "M-25 操作审计日志" },
    ],
  },
];

export const TOP_TABS: { label: string; group: string; prefer: string }[] = [
  { label: "工作台", group: "工作台", prefer: "01" },
  { label: "合同", group: "合同", prefer: "02" },
  { label: "审查审批", group: "审查审批", prefer: "04" },
  { label: "协商签署", group: "协商签署", prefer: "07" },
  { label: "履约", group: "履约", prefer: "11" },
  { label: "监控看板", group: "监控看板", prefer: "17" },
  { label: "规则", group: "规则", prefer: "18" },
  { label: "移动端", group: "审查审批", prefer: "06" },
];

export const MODULE_COUNT = NAV_GROUPS.reduce((sum, group) => sum + group.items.length, 0);

export function moduleCodeOf(pathCode: string) {
  const padded = pathCode.padStart(2, "0");
  return `M-${padded}`;
}
