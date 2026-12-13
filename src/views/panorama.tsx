import Link from "next/link";
import { PostButton } from "@/components/client";
import { ChinaGeoMap, Pulse, Ring, Sparkline } from "@/components/tech-viz";
import { ZoomSwitch } from "@/components/zoom-switch";
import { regionName } from "@/domain/geo";
import { keepQuery } from "@/domain/query-string";
import { panoramaContracts, panoramaExecutive, type BoardQuery } from "@/server/boards";
import { getUiMode } from "@/server/ui-mode";
import { ModeToggle } from "@/components/mode-toggle";

function yuan(value: number) {
  if (!value) return "¥0";
  if (value >= 100000000) return `¥${(value / 100000000).toFixed(2)} 亿`;
  if (value >= 10000) return `¥${Math.round(value / 10000).toLocaleString("zh-CN")} 万`;
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

const stageColor = ["#6B777D", "#2563EB", "#1D4ED8", "#3B82F6", "#059669"];

export async function Panorama({ userId, query, view }: { userId: string; query: BoardQuery; view: "coarse" | "fine" }) {
  const [mode, data] = await Promise.all([getUiMode(userId), view === "fine" ? null : panoramaExecutive(userId, query)]);
  const current = query as Record<string, string | undefined>;
  const coarseHref = `/m/01${keepQuery(current, { view: "coarse", board: "panorama" })}`;
  const fineHref = `/m/01${keepQuery(current, { view: "fine", board: "panorama" })}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-01 全景看板 · 工作台</div>
          <h1 className="text-xl font-semibold text-ink">Boss 端 · 全流程任务流全景看板</h1>
          <p className="text-xs text-muted">四层全景 · 数据实时聚合自合同、审批、风险、字段、履约与审计表</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-brand-tint px-2 py-1 text-[11px] text-action">零 Mock · 刚刚更新</span>
            <ZoomSwitch view={view} coarseHref={coarseHref} fineHref={fineHref} moduleCode="01" />
          </div>
          <div className="flex gap-2">
            <ModeToggle mode={mode} />
            <Link className="btn btn-ghost" href="/m/01?board=workbench&view=fine&tab=todo">我的待审批</Link>
            <Link className="btn btn-ghost" href="/m/05">待审批队列</Link>
          </div>
        </div>
      </div>
      {view === "fine" ? <Fine userId={userId} query={query} current={current} /> : data ? <Coarse data={data} current={current} mode={mode} /> : null}
    </div>
  );
}

function Coarse({ data, current, mode }: { data: Awaited<ReturnType<typeof panoramaExecutive>>; current: Record<string, string | undefined>; mode: "visual" | "table" }) {
  const link = (patch: Record<string, string | null | undefined>) => `/m/01${keepQuery(current, { view: "fine", board: "panorama", dataVersion: data.dataVersion, ...patch })}`;
  const k = data.kpi;
  const cards = [
    { title: "在途合同 · 审批总额", value: `${k.inFlight} 件`, sub: yuan(k.inFlightAmount), hint: `较上周 ${k.weekDelta >= 0 ? "+" : ""}${k.weekDelta} · ${k.stageCount} 个在途阶段`, href: link({ inflight: "1" }), tone: "border-progress-line bg-progress-tint" },
    { title: "超期 / 卡顿件数", value: `${k.overdue}`, sub: `超期率 ${k.overdueRate}%`, hint: `审查 ${k.overdueReview} · 决策 ${k.overdueDecide} · 签署 ${k.overdueSign}`, href: link({ inflight: "1", sla: "overdue" }), tone: "border-[#FCA5A5] bg-[#FEF2F2]", alert: true },
    { title: "审批积压任务", value: `${k.backlog}`, sub: `会签 ${k.countersignPending}`, hint: `超 SLA ${k.backlogOverdue}`, href: link({ backlog: "1", inflight: "1" }), tone: "border-[#FDE68A] bg-[#FEF3C7]" },
    { title: "高风险未处置项", value: `${k.highOpen}`, sub: `阻断 ${k.blocked}`, hint: `涉及 ${k.highContracts} 份合同`, href: link({ risk: "high", inflight: "1" }), tone: "border-[#FCA5A5] bg-[#FEF2F2]", alert: true },
    { title: "AI 平均抽取置信度", value: k.avgConfidence == null ? "暂无" : `${k.avgConfidence}%`, sub: `低置信 ${k.lowConfidence} 件`, hint: "分桶 ≥0.85 / 0.60–0.85 / <0.60", href: link({ bucket: "low", inflight: "1" }), tone: "border-line bg-white" },
    { title: "归档 / 履约 / 相对方预警", value: `${k.health}`, sub: "异常合计", hint: "点击下钻健康项", href: link({ health: "seal", inflight: "1" }), tone: "border-[#FCA5A5] bg-[#FEF2F2]", alert: k.health > 0 },
  ];
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap gap-2 text-xs" action="/m/01">
        <input type="hidden" name="board" value="panorama" />
        <input type="hidden" name="view" value="coarse" />
        <select className="field !w-auto" name="centerId" defaultValue={current.centerId || ""}><option value="">中心：全部</option>{data.filters.centers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select className="field !w-auto" name="entityId" defaultValue={current.entityId || ""}><option value="">法人主体：全部</option>{data.filters.entities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select className="field !w-auto" name="range" defaultValue={current.range || "month"}><option value="week">近 7 天</option><option value="month">本月</option><option value="quarter">本季</option></select>
        <select className="field !w-auto" name="tier" defaultValue={current.tier || ""}><option value="">金额档：全部</option><option value="LT_100K">&lt;10 万</option><option value="MID_100K_500K">10–50 万</option><option value="GE_500K">50 万+</option></select>
        <button className="btn btn-primary" type="submit">筛选</button>
      </form>
      <section>
        <h2 className="mb-2 text-sm font-semibold">1 核心 KPI</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          {cards.map((card) => (
            <Link key={card.title} href={card.href} className="card p-3">
              <div className="flex items-center justify-between text-[11px] text-muted">{card.alert ? <span className="text-danger">! {card.title}</span> : <span className="inline-flex items-center gap-1"><Pulse />{card.title}</span>}<span className="text-faint">↘</span></div>
              <div className="mt-1 text-2xl font-semibold text-ink">{card.value}</div>
              <Sparkline values={data.geo.spark} />
              <div className="text-sm text-ink">{card.sub}</div>
              <div className="mt-1 text-[11px] text-faint">{card.hint}</div>
            </Link>
          ))}
        </div>
      </section>
      <section className="card p-4">
        <h2 className="mb-3 text-sm font-semibold">2 全流程 5 阶段</h2>
        {data.empty ? <p className="text-sm text-muted">暂无真实业务记录</p> : null}
        <div className={`grid gap-2 ${mode === "table" ? "" : "lg:grid-cols-5"}`}>
          {data.stages.map((stage, index) => (
            <Link key={stage.key} href={link(stage.key === "closed" ? { stage: "closed" } : { stage: stage.key, inflight: "1" })} className="flow-stage relative rounded-lg border border-line bg-[var(--card)] px-3 py-3 text-ink">
              <div className="text-xs text-grey"><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: stageColor[index] }} />{index + 1}. {stage.name}</div>
              <div className="text-2xl font-semibold">{stage.count}</div>
              <div className="text-xs text-muted">{yuan(stage.amount)} · 均停 {stage.avgDwellDays} 天</div>
              {stage.overdue ? <span className="absolute right-2 top-2 rounded bg-danger-tint px-1.5 py-0.5 text-[10px] font-bold text-danger">! 超期 {stage.overdue}</span> : null}
            </Link>
          ))}
        </div>
      </section>
      <div className="grid gap-3 xl:grid-cols-[1.2fr_.8fr]">
        <ChinaGeoMap nodes={data.geo.nodes} flows={data.geo.flows} unassigned={data.geo.unassigned} hrefFor={(region) => link({ region, inflight: "1" })} />
        <section className="card flex flex-col justify-center gap-4 p-4">
          <Ring value={data.kpi.inFlight ? Math.round((1 - data.kpi.overdue / data.kpi.inFlight) * 100) : null} label="在途 SLA 内占比" tone="ok" />
          <Ring value={data.kpi.avgConfidence} label="AI 抽取置信度" />
        </section>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">3 中心 / 部门 / 处理人负载</h2>
            <div className="flex gap-1 text-xs">
              {(["center", "dept", "assignee"] as const).map((key) => (
                <Link key={key} className={`rounded border px-2 py-1 ${data.load.dimension === key ? "border-[#D1D5DB] bg-[#F3F4F6] text-ink" : "border-transparent text-muted"}`} href={`/m/01${keepQuery(current, { board: "panorama", view: "coarse", load: key })}`}>{key === "center" ? "按中心" : key === "dept" ? "按部门" : "按处理人"}</Link>
              ))}
            </div>
          </div>
          {!data.load.rows.length ? <p className="text-sm text-muted">暂无真实业务记录</p> : data.load.rows.map((row) => {
            const total = Math.max(1, row.total);
            return (
              <Link key={row.id} href={link(data.load.dimension === "assignee" ? { assignee: row.id, inflight: "1" } : data.load.dimension === "center" ? { centerId: row.id, inflight: "1" } : { deptId: row.id, inflight: "1" })} className="mb-2 block">
                <div className="flex justify-between text-xs"><span>{row.name}</span><span className="text-muted">{row.total}</span></div>
                <div className="mt-1 flex h-2 overflow-hidden rounded bg-[#F5F5F4]">
                  <i style={{ width: `${(row.normal / total) * 100}%` }} className="bg-[#059669]" />
                  <i style={{ width: `${(row.warn / total) * 100}%` }} className="bg-[#D97706]" />
                  <i style={{ width: `${(row.overdue / total) * 100}%` }} className="bg-danger" />
                  <i style={{ width: `${(row.severe / total) * 100}%` }} className="bg-danger-text" />
                </div>
              </Link>
            );
          })}
          <p className="mt-2 text-[11px] text-faint">正常 · 预警 · 超期 · 严重超期</p>
        </section>
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">3 AI 审查与抽取质量</h2>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded border border-line p-2"><div className="text-muted">采纳率</div><b>{data.ai.adoptRate == null ? "暂无" : `${data.ai.adoptRate}%`}</b></div>
            <div className="rounded border border-line p-2"><div className="text-muted">低置信待复核</div><b className="text-warn">{data.ai.lowRecheck}</b></div>
            <div className="rounded border border-line p-2"><div className="text-muted">人工修正率</div><b>{data.ai.manualRate == null ? "暂无" : `${data.ai.manualRate}%`}</b></div>
          </div>
          <div className="mt-3 flex h-3 overflow-hidden rounded">
            <i className="bg-[#059669]" style={{ width: `${data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low ? (data.ai.bands.high / (data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low)) * 100 : 0}%` }} />
            <i className="bg-[#D97706]" style={{ width: `${data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low ? (data.ai.bands.mid / (data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low)) * 100 : 0}%` }} />
            <i className="bg-[#B91C1C]" style={{ width: `${data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low ? (data.ai.bands.low / (data.ai.bands.high + data.ai.bands.mid + data.ai.bands.low)) * 100 : 0}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-muted">高置信 ≥0.85 {data.ai.bands.high} · 中置信 0.60–0.85 {data.ai.bands.mid} · 低置信 &lt;0.60 {data.ai.bands.low}</p>
          <div className="mt-2 text-xs">
            {data.ai.topLowFields.length ? data.ai.topLowFields.map((field) => <div key={field.key} className="flex justify-between border-t border-line py-1"><span>{field.label}</span><span className="text-[#B91C1C]">! {field.count}</span></div>) : <p className="text-muted">暂无低置信字段</p>}
          </div>
        </section>
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold">4 后端闭环与风控健康</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <Health href={link({ health: "seal", inflight: "1" })} title="签署与归档逾期" value={data.health.sealArchive} />
          <Health href={link({ health: "perf", inflight: "1" })} title="履约付款异常" value={data.health.perf} />
          <Health href={link({ health: "party", inflight: "1" })} title="相对方风险预警" value={data.health.counterparty} />
          <Health href="/m/25" title="近 7 日越权与权限变更" value={data.health.audit7d} />
        </div>
      </section>
    </div>
  );
}

function Health({ href, title, value }: { href: string; title: string; value: number }) {
  return (
    <Link href={href} className="card p-3">
      <div className="text-xs text-muted">{value ? <span className="text-danger">! </span> : <span className="text-ok">● </span>}{title}</div>
      <div className="text-2xl font-semibold">{value} <span className="text-sm">{value ? "笔" : ""}</span></div>
    </Link>
  );
}

async function Fine({ userId, query, current }: { userId: string; query: BoardQuery; current: Record<string, string | undefined> }) {
  const data = await panoramaContracts(userId, query);
  const chips = [
    query.stage ? ["stage", `阶段：${query.stage}`] : null,
    query.sla ? ["sla", `状态：${query.sla === "overdue" ? "仅看超期" : query.sla}`] : null,
    query.assignee ? ["assignee", "处理人"] : null,
    query.deptId ? ["deptId", "部门"] : null,
    query.risk ? ["risk", "高风险"] : null,
    query.bucket ? ["bucket", "低置信"] : null,
    query.health ? ["health", query.health] : null,
    query.backlog ? ["backlog", "积压"] : null,
    query.inflight ? ["inflight", "在途"] : null,
    query.region ? ["region", `区域：${regionName(query.region)}`] : null,
  ].filter((item): item is [string, string] => !!item);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link className="btn btn-ghost" href={`/m/01${keepQuery(current, { view: "coarse", board: "panorama", stage: null, sla: null, assignee: null, risk: null, bucket: null, health: null, backlog: null, inflight: null, q: null, page: null })}`}>← 返回全局总览</Link>
        <div className="text-sm text-muted">全流程全景总览{chips.length ? ` / ${chips.map((chip) => chip[1]).join(" / ")}` : ""} · {data.total} 件</div>
      </div>
      {data.stale ? <p className="rounded bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">数据已更新，请刷新。</p> : null}
      <div className="flex flex-wrap gap-2 text-xs">
        {chips.map((chip) => (
          <Link key={chip[0]} className="rounded-full border border-[#D1D5DB] bg-[#F3F4F6] px-2 py-1 text-ink" href={`/m/01${keepQuery(current, { [chip[0]]: null, view: "fine", board: "panorama" })}`}>{chip[1]} ×</Link>
        ))}
        {chips.length ? <Link className="text-muted" href={`/m/01${keepQuery(current, { view: "fine", board: "panorama", stage: null, sla: null, assignee: null, risk: null, bucket: null, health: null, backlog: null, inflight: null, region: null })}`}>一键清空</Link> : null}
      </div>
      <div className="grid gap-2 md:grid-cols-5">
        <Stat label="命中合同" value={`${data.summary.matched} 件`} />
        <Stat label="涉及审批总额" value={yuan(data.summary.amount)} />
        <Stat label="平均超期" value={`${data.summary.avgOverdue} 天`} />
        <Stat label="高风险未处置" value={`${data.summary.highOpen}`} />
        <Stat label="最低 AI 置信度" value={data.summary.minConfidence == null ? "暂无" : `${data.summary.minConfidence}%`} />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F7F5F5] text-muted"><tr>{["合同", "中心 / 部门", "金额", "阶段", "处理人", "停留 / SLA", "风险 / 置信", "操作"].map((head) => <th key={head} className="px-2 py-2 font-medium">{head}</th>)}</tr></thead>
          <tbody>
            {data.items.map((row) => (
              <tr key={row.contractId} className="border-t border-line">
                <td className="px-2 py-2"><div className="font-semibold">{row.name}</div><div className="text-faint">{row.contractNo} · {row.counterparty}</div></td>
                <td className="px-2 py-2">{row.centerName}<div className="text-faint">{row.departmentName}</div></td>
                <td className="px-2 py-2">{yuan(row.amount)}<div className="text-faint">{row.amountTier || "未分档"}</div></td>
                <td className="px-2 py-2">{row.stageName}<div className="text-faint">{row.nodeName}</div></td>
                <td className="px-2 py-2">{row.assigneeName}</td>
                <td className="px-2 py-2">{row.dwellDays} 天 {row.state === "overdue" || row.state === "severe" ? <span className="rounded bg-[#FEF2F2] px-1 text-[#DC2626]">! 超期 {row.overdueDays}</span> : row.state === "warn" ? <span className="text-[#D97706]">预警</span> : <span className="text-[#059669]">正常</span>}</td>
                <td className="px-2 py-2">{row.highOpen ? <span className="text-[#B91C1C]">! {row.highOpen} 未处置</span> : "0"}<div className="text-faint">{row.minConfidence == null ? "无抽取" : `AI ${(row.minConfidence * 100).toFixed(0)}%`}</div></td>
                <td className="px-2 py-2"><div className="flex gap-1"><Link className="btn btn-ghost" href={`/m/03?id=${row.contractId}`}>合同详情</Link>{row.taskId ? <PostButton url={`/api/v3/approvals/${row.contractId}/urge`} payload={{ taskId: row.taskId }} label="一键催办" /> : null}</div></td>
              </tr>
            ))}
            {!data.items.length ? <tr><td className="px-3 py-6 text-muted" colSpan={8}>暂无真实业务记录</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-faint">一键催办写入站内通知与审计日志。共 {data.total} 条 · 第 {data.page} 页</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="card p-3"><div className="text-[11px] text-muted">{label}</div><div className="text-lg font-semibold">{value}</div></div>;
}

