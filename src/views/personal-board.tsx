import Link from "next/link";
import { ModeToggle } from "@/components/mode-toggle";
import { ChinaGeoMap, Pulse, Ring, Sparkline } from "@/components/tech-viz";
import { ZoomSwitch } from "@/components/zoom-switch";
import { PIPELINE } from "@/domain/flow-sla";
import { regionName } from "@/domain/geo";
import { keepQuery } from "@/domain/query-string";
import { filterWorkbench, workbenchBoard, type BoardQuery } from "@/server/boards";
import { loadMenu } from "@/server/menu";
import { getUiMode } from "@/server/ui-mode";

export async function PersonalBoard({ userId, query, view, panorama }: { userId: string; query: BoardQuery; view: "coarse" | "fine"; panorama: boolean }) {
  const [mode, board, menu] = await Promise.all([getUiMode(userId), workbenchBoard(userId, query), loadMenu(userId)]);
  const current = query as Record<string, string | undefined>;
  const tab = query.tab || "todo";
  const items = filterWorkbench(board.items, { ...query, tab: view === "fine" ? tab : undefined });
  const coarseHref = `/m/01${keepQuery(current, { view: "coarse", board: "workbench" })}`;
  const fineHref = `/m/01${keepQuery(current, { view: "fine", board: "workbench", tab })}`;
  const shortcuts = menu.modules.filter((item) => item.code !== "M-01");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-01 我的工作台</div>
          <h1 className="text-xl font-semibold">我的工作台</h1>
          <p className="text-xs text-muted">{board.roleCode} · 数字来自审批任务、合同与通知，不使用演示假数</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ZoomSwitch view={view} coarseHref={coarseHref} fineHref={fineHref} moduleCode="01" />
          <div className="flex gap-2">
            {menu.modules.some((item) => item.code === "M-02" && item.verbs.write) ? <Link className="btn btn-primary" href="/m/02">＋ 发起合同审查</Link> : <Link className="btn btn-primary" href={shortcuts[0] ? `/m/${shortcuts[0].id}` : "/m/01"}>进入待办</Link>}
            <ModeToggle mode={mode} />
            {panorama ? <Link className="btn btn-ghost" href="/m/01?board=panorama">全景看板</Link> : null}
          </div>
        </div>
      </div>
      {view === "coarse" ? <Coarse board={board} current={current} shortcuts={shortcuts} mode={mode} /> : <Fine board={board} items={items} current={current} tab={tab} />}
    </div>
  );
}

function Coarse({ board, current, shortcuts, mode }: { board: Awaited<ReturnType<typeof workbenchBoard>>; current: Record<string, string | undefined>; shortcuts: { id: string; code: string; label: string; badge: number }[]; mode: "visual" | "table" }) {
  const link = (patch: Record<string, string | null | undefined>) => `/m/01${keepQuery(current, { view: "fine", board: "workbench", ...patch })}`;
  const k = board.kpis;
  const totalRisk = board.riskDist.high + board.riskDist.mid + board.riskDist.low;
  if (board.variant === "config" && board.config) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-4">
          <Card href="/m/18?status=review" title="待我复核" value={board.config.pendingReview.length} spark={board.sparks.todayTodo} />
          <Card href="/m/18" title="我提交待复核" value={board.config.minePending.length} spark={board.sparks.assigned} />
          <Card href="/m/25?tab=ops" title="失败同步" value={board.config.failedSyncs.length} spark={board.sparks.urgentOverdue} />
          <Card href="/m/25?tab=ops" title="降级告警" value={board.config.degraded} alert={board.config.degraded > 0} spark={board.sparks.highRisk} />
        </div>
        <section className="card p-4 text-sm">
          <h2 className="mb-2 font-semibold">待我复核</h2>
          {board.config.pendingReview.map((rule) => <Link key={rule.id} className="block" href="/m/18?status=review">{rule.code} {rule.question}</Link>)}
          {!board.config.pendingReview.length ? <p className="text-muted">没有待你复核的规则。</p> : null}
          <h2 className="mb-2 mt-3 font-semibold">我提交待复核</h2>
          {board.config.minePending.map((rule) => <p key={rule.id}>{rule.code} · {rule.status}</p>)}
          {board.config.failedSyncs.map((row) => <p key={row.id} className="text-muted">{row.summary}</p>)}
        </section>
      </div>
    );
  }
  if (board.variant === "ops" && board.ops) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <Card href="/m/25" title="配置变更审计" value={board.ops.configChanges} spark={board.sparks.todayTodo} />
          <Card href="/m/25?tab=ops" title="失败同步" value={board.ops.failedSyncs.length} spark={board.sparks.urgentOverdue} />
          <Card href="/m/25?tab=ops" title="24h 降级" value={board.ops.degraded} alert={board.ops.degraded > 0} spark={board.sparks.highRisk} />
        </div>
        {board.ops.syncs.length ? board.ops.syncs.map((row) => <p key={row.id} className="text-sm text-muted">{row.summary}</p>) : <p className="text-sm text-muted">暂无同步日志</p>}
        {board.ops.failedSyncs.map((row) => <p key={row.id} className="text-sm text-warn">! {row.summary}</p>)}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <Card href={link({ tab: "todo" })} title="今日待办" value={k.todayTodo} spark={board.sparks.todayTodo} />
        <Card href={link({ tab: "todo", sla: "overdue" })} title="加急 / 超期" value={k.urgentOverdue} alert spark={board.sparks.urgentOverdue} />
        <Card href={link({ tab: "todo" })} title="指派给我的合同" value={k.assigned} spark={board.sparks.assigned} />
        <Card href={link({ tab: "todo", risk: "HIGH" })} title="高风险待办" value={board.riskDist.high} alert={board.riskDist.high > 0} spark={board.sparks.highRisk} />
        <Card href={link({ tab: "done" })} title="本周已办" value={k.doneThisWeek} spark={board.sparks.doneThisWeek} />
      </div>
      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">我经手的五段进度</h2>
        <div className="grid gap-2 md:grid-cols-5">
          {PIPELINE.map((stage) => {
            const count = board.items.filter((item) => item.stage === stage.key && item.contractId).length;
            const late = board.items.filter((item) => item.stage === stage.key && (item.sla.state === "overdue" || item.sla.state === "severe")).length;
            return (
              <Link key={stage.key} href={link({ tab: "todo", stage: stage.key })} className="flow-stage rounded-lg border border-line bg-[var(--card)] px-3 py-2">
                <div className="text-[11px] text-grey">{stage.name} <span className="text-faint">↘</span></div>
                <div className="text-xl font-semibold">{count}</div>
                {late ? <div className="text-[11px] text-danger">! 超期 {late}</div> : <div className="text-[11px] text-progress">进行中</div>}
              </Link>
            );
          })}
        </div>
      </section>
      <div className="grid gap-3 xl:grid-cols-[1.15fr_.85fr]">
        <ChinaGeoMap nodes={board.geo.nodes} flows={board.geo.flows} unassigned={board.geo.unassigned} hrefFor={(region) => link({ region, tab: "todo" })} />
        <section className="card flex flex-col justify-center gap-3 p-4">
          <Ring value={board.sla.rate} label="已办 SLA 内占比" tone="ok" />
          <p className="text-[11px] text-faint">没有已办记录时仪表显示暂无，不估算。</p>
        </section>
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <section className="card p-4">
          <h2 className="text-sm font-semibold">待办风险分布</h2>
          <p className="text-3xl font-semibold">{totalRisk}</p>
          {mode === "table" ? <p className="text-xs text-muted">高 {board.riskDist.high} · 中 {board.riskDist.mid} · 低 {board.riskDist.low}</p> : (
            <div className="mt-2 space-y-1 text-sm">
              <Link href={link({ tab: "todo", risk: "HIGH", status: "pending" })}>高风险 {board.riskDist.high}</Link>
              <Link className="block" href={link({ tab: "todo", risk: "MID", status: "pending" })}>中风险 {board.riskDist.mid}</Link>
              <Link className="block" href={link({ tab: "todo", risk: "LOW", status: "pending" })}>低风险 {board.riskDist.low}</Link>
            </div>
          )}
          {!totalRisk ? <p className="text-xs text-muted">暂无真实业务记录</p> : null}
        </section>
        <section className="card p-4 text-sm">
          <h2 className="mb-2 text-sm font-semibold">处理状态</h2>
          <Link className="block" href={link({ tab: "todo", status: "pending" })}>待审查 {board.statusDist.pending}</Link>
          <Link className="block" href={link({ tab: "todo", status: "reviewing" })}>审查中 {board.statusDist.reviewing}</Link>
          <Link className="block" href={link({ tab: "returned", status: "returned" })}>退回待补 {board.statusDist.returned}</Link>
          <Link className="block" href={link({ tab: "done", status: "submitted" })}>已提交意见 {board.statusDist.submitted}</Link>
        </section>
        <section className="card p-4">
          <h2 className="text-sm font-semibold">SLA 健康度</h2>
          <p className="text-3xl font-semibold text-[#059669]">{board.sla.rate == null ? "暂无" : `${board.sla.rate}%`}</p>
          <p className="text-xs text-muted">已办任务中未超期的比例。没有已办记录时不显示估算值。</p>
        </section>
      </div>
      <section>
        <div className="mb-2 flex justify-between"><h2 className="text-sm font-semibold">今日优先处理</h2><Link className="text-xs text-action" href={link({ tab: "todo" })}>查看全部 {board.counts.todo} 件</Link></div>
        <div className="grid gap-3 md:grid-cols-3">
          {board.priority.map((item) => (
            <Link key={item.taskId} href={item.href} className="card p-3">
              <div className="text-xs">{item.risk === "HIGH" ? "! 高风险" : item.risk} · 停留 {item.dwellDays} 天</div>
              <div className="font-semibold">{item.title}</div>
              <div className="text-xs text-muted">{item.contractNo} · {item.aiHits[0] || "暂无 AI 命中"}</div>
            </Link>
          ))}
          {!board.priority.length ? <p className="text-sm text-muted">暂无待办。可从授权模块发起合同。</p> : null}
        </div>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">快捷入口</h2>
        <div className="flex flex-wrap gap-2">
          {shortcuts.map((item) => <Link key={item.code} className="btn btn-ghost" href={`/m/${item.id}`}>{item.label}{item.badge ? ` ${item.badge}` : ""}</Link>)}
        </div>
      </section>
    </div>
  );
}

function Card({ href, title, value, alert, spark = [] }: { href: string; title: string; value: number; alert?: boolean; spark?: number[] }) {
  return (
    <Link href={href} className="card p-3">
      <div className="flex items-center justify-between text-[11px] text-muted">{alert && value ? <span className="text-danger">! {title}</span> : <span className="inline-flex items-center gap-1"><Pulse />{title}</span>}<span className="text-faint">↘</span></div>
      <div className="text-2xl font-semibold">{value}</div>
      <Sparkline values={spark} />
    </Link>
  );
}

function Fine({ board, items, current, tab }: { board: Awaited<ReturnType<typeof workbenchBoard>>; items: ReturnType<typeof filterWorkbench>; current: Record<string, string | undefined>; tab: string }) {
  const tabs = [
    ["todo", "我的待办", board.counts.todo],
    ["done", "我已处理", board.counts.done],
    ["cc", "抄送我的", board.counts.cc],
    ["returned", "我发起的退回", board.counts.returned],
  ] as const;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        {tabs.map(([key, label, count]) => <Link key={key} className={`rounded-full border px-3 py-1 ${tab === key ? "border-[#D1D5DB] bg-[#F3F4F6] text-ink" : "border-transparent bg-white text-muted"}`} href={`/m/01${keepQuery(current, { view: "fine", board: "workbench", tab: key })}`}>{label} {count}</Link>)}
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {current.risk ? <Link href={`/m/01${keepQuery(current, { risk: null })}`}>风险：{current.risk} ×</Link> : null}
        {current.status ? <Link href={`/m/01${keepQuery(current, { status: null })}`}>状态：{current.status} ×</Link> : null}
        {current.sla ? <Link href={`/m/01${keepQuery(current, { sla: null })}`}>SLA：{current.sla} ×</Link> : null}
        {current.region ? <Link href={`/m/01${keepQuery(current, { region: null })}`}>区域：{regionName(current.region)} ×</Link> : null}
        <Link href={`/m/01${keepQuery(current, { risk: null, status: null, sla: null, q: null, stage: null, region: null })}`}>一键清空</Link>
        <a className="btn btn-ghost" href={`/api/v3/workbench/tasks/export?${new URLSearchParams(Object.entries(current).filter((entry): entry is [string, string] => !!entry[1])).toString()}`}>导出</a>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F7F5F5] text-muted"><tr>{["事项", "阶段", "来源", "停留", "风险", "SLA", "AI 命中", "操作"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}</tr></thead>
          <tbody>
            {items.slice(0, 20).map((item) => (
              <tr key={item.taskId} className="border-t border-line">
                <td className="px-2 py-2"><div className="font-semibold">{item.title}</div><div className="text-faint">{item.contractNo}</div></td>
                <td className="px-2 py-2">{item.stageName}</td>
                <td className="px-2 py-2">{item.fromDept} / {item.fromUser}</td>
                <td className="px-2 py-2">{item.dwellDays} 天</td>
                <td className="px-2 py-2">{item.risk === "HIGH" ? "! 高" : item.risk}</td>
                <td className="px-2 py-2">{item.sla.state === "overdue" || item.sla.state === "severe" ? <span className="text-[#DC2626]">! 超期 {item.sla.overDays}</span> : item.sla.state === "warn" ? <span className="text-[#D97706]">预警</span> : "正常"}</td>
                <td className="px-2 py-2">{item.aiHits[0] || "—"}</td>
                <td className="px-2 py-2">{item.contractId ? <Link className="text-ink hover:underline" href={`${item.href}${item.href.includes("?") ? "&" : "?"}back=${encodeURIComponent(`/m/01${keepQuery(current, {})}`)}`}>{item.actions.includes("review") ? "去审查" : "去办理"} →</Link> : null}</td>
              </tr>
            ))}
            {!items.length ? <tr><td colSpan={8} className="px-3 py-6 text-muted">暂无真实业务记录</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-faint">共 {items.length} 条 · 与总览使用同一份任务快照 {board.dataVersion}</p>
    </div>
  );
}
