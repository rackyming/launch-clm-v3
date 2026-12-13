import Link from "next/link";
import { ModeToggle } from "@/components/mode-toggle";
import { ChinaGeoMap, Pulse, Ring, Sparkline } from "@/components/tech-viz";
import { ZoomSwitch } from "@/components/zoom-switch";
import { PIPELINE } from "@/domain/flow-sla";
import { regionName } from "@/domain/geo";
import { LENS_LABEL } from "@/domain/role-desk";
import { keepQuery } from "@/domain/query-string";
import { filterWorkbench, workbenchBoard, type BoardQuery } from "@/server/boards";
import { loadMenu } from "@/server/menu";
import { getUiMode } from "@/server/ui-mode";

export async function PersonalBoard({ userId, query, view, panorama }: { userId: string; query: BoardQuery; view: "coarse" | "fine"; panorama: boolean }) {
  const [mode, board, menu] = await Promise.all([getUiMode(userId), workbenchBoard(userId, query), loadMenu(userId)]);
  const current = query as Record<string, string | undefined>;
  const tab = query.tab || "todo";
  const items = filterWorkbench(board.items, { ...query, tab: view === "fine" && !query.lens ? tab : undefined });
  const coarseHref = `/m/01${keepQuery(current, { view: "coarse", board: "workbench", lens: null })}`;
  const fineHref = `/m/01${keepQuery(current, { view: "fine", board: "workbench", tab })}`;
  const desk = board.desk;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-01 {desk.title}</div>
          <h1 className="text-xl font-semibold text-ink">{desk.title}工作台</h1>
          <p className="text-xs text-muted">{desk.subject} · {desk.blurb} · 可读 {desk.readModules.length} 个模块 · 数字来自业务表</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ZoomSwitch view={view} coarseHref={coarseHref} fineHref={fineHref} moduleCode="01" />
          <div className="flex flex-wrap justify-end gap-2">
            <Link className="btn btn-primary" href={desk.primary.href}>{desk.primary.label}</Link>
            <ModeToggle mode={mode} />
            {desk.panorama && panorama ? <Link className="btn btn-ghost" href="/m/01?board=panorama">管理层全景</Link> : null}
          </div>
        </div>
      </div>
      {view === "coarse" ? <Coarse board={board} current={current} mode={mode} /> : <Fine board={board} items={items} current={current} tab={tab} lens={query.lens} />}
    </div>
  );
}

function Coarse({ board, current, mode }: { board: Awaited<ReturnType<typeof workbenchBoard>>; current: Record<string, string | undefined>; mode: "visual" | "table" }) {
  const link = (patch: Record<string, string | null | undefined>) => `/m/01${keepQuery(current, { view: "fine", board: "workbench", ...patch })}`;
  const desk = board.desk;
  const totalRisk = board.riskDist.high + board.riskDist.mid + board.riskDist.low;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {desk.metrics.map((metric) => (
          <Link key={metric.key} href={link({ lens: metric.lens, tab: metric.lens === "done" ? "done" : null })} className="card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">{metric.alert ? <span className="text-danger">!</span> : <Pulse />}{metric.label}</span>
              <span className="text-faint">↘</span>
            </div>
            <div className="text-2xl font-semibold text-ink">{metric.value}</div>
            {metric.key === "sla" ? <Ring value={board.sla.rate} label="已办 SLA 内占比" tone="ok" /> : <Sparkline values={board.geo.spark} />}
            <div className="text-[11px] text-faint">{metric.value === 0 || metric.value === "暂无" ? "暂无真实业务记录" : metric.hint}</div>
          </Link>
        ))}
      </div>
      {board.variant === "config" && board.config ? (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-4">
            <Link href="/m/18?status=review" className="card p-3">
              <div className="text-[11px] text-muted">待我复核</div>
              <div className="text-2xl font-semibold">{board.config.pendingReview.length}</div>
              <Sparkline values={board.sparks.todayTodo} />
            </Link>
            <Link href="/m/18" className="card p-3">
              <div className="text-[11px] text-muted">我提交待复核</div>
              <div className="text-2xl font-semibold">{board.config.minePending.length}</div>
              <Sparkline values={board.sparks.assigned} />
            </Link>
            <Link href="/m/25?tab=ops" className="card p-3">
              <div className="text-[11px] text-muted">失败同步</div>
              <div className="text-2xl font-semibold">{board.config.failedSyncs.length}</div>
              <Sparkline values={board.sparks.urgentOverdue} />
            </Link>
            <Link href="/m/25?tab=ops" className="card p-3">
              <div className="text-[11px] text-muted">{board.config.degraded > 0 ? "! 降级告警" : "降级告警"}</div>
              <div className="text-2xl font-semibold">{board.config.degraded}</div>
              <Sparkline values={board.sparks.highRisk} />
            </Link>
          </div>
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">待我复核</h2>
            {board.config.pendingReview.map((rule) => <Link key={rule.id} className="block" href="/m/18?status=review">{rule.code} {rule.question}</Link>)}
            {!board.config.pendingReview.length ? <p className="text-muted">没有待你复核的规则。</p> : null}
            <h2 className="mb-2 mt-3 font-semibold">我提交待复核</h2>
            {board.config.minePending.map((rule) => <p key={rule.id}>{rule.code} · {rule.status}</p>)}
            {!board.config.minePending.length ? <p className="text-muted">没有待复核的提交。</p> : null}
            <h2 className="mb-2 mt-3 font-semibold">失败同步</h2>
            {board.config.failedSyncs.map((row) => <p key={row.id} className="text-muted">{row.summary}</p>)}
            {!board.config.failedSyncs.length ? <p className="text-muted">暂无失败同步。</p> : null}
          </section>
        </div>
      ) : null}
      {board.variant === "ops" && board.ops ? (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Link href="/m/25" className="card p-3">
              <div className="text-[11px] text-muted">配置变更审计</div>
              <div className="text-2xl font-semibold">{board.ops.configChanges}</div>
              <Sparkline values={board.sparks.todayTodo} />
            </Link>
            <Link href="/m/25?tab=ops" className="card p-3">
              <div className="text-[11px] text-muted">失败同步</div>
              <div className="text-2xl font-semibold">{board.ops.failedSyncs.length}</div>
              <Sparkline values={board.sparks.urgentOverdue} />
            </Link>
            <Link href="/m/25?tab=ops" className="card p-3">
              <div className="text-[11px] text-muted">{board.ops.degraded > 0 ? "! 24h 降级" : "24h 降级"}</div>
              <div className="text-2xl font-semibold">{board.ops.degraded}</div>
              <Sparkline values={board.sparks.highRisk} />
            </Link>
          </div>
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">同步日志</h2>
            {board.ops.syncs.length ? board.ops.syncs.map((row) => <p key={row.id} className="text-sm text-muted">{row.summary}</p>) : <p className="text-sm text-muted">暂无同步日志</p>}
            {board.ops.failedSyncs.map((row) => <p key={row.id} className="text-sm text-warn">! {row.summary}</p>)}
          </section>
        </div>
      ) : null}
      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">我经手的五段进度</h2>
        <div className="grid gap-2 md:grid-cols-5">
          {PIPELINE.map((stage) => {
            const count = board.items.filter((item) => item.stage === stage.key && item.contractId).length;
            const late = board.items.filter((item) => item.stage === stage.key && (item.sla.state === "overdue" || item.sla.state === "severe")).length;
            return (
              <Link key={stage.key} href={link({ lens: null, tab: "todo", stage: stage.key })} className="flow-stage rounded-lg border border-[var(--card-line)] bg-[var(--card)] px-3 py-2">
                <div className="text-[11px] text-grey">{stage.name} <span className="text-faint">↘</span></div>
                <div className="text-xl font-semibold">{count}</div>
                {late ? <div className="text-[11px] text-danger">! 超期 {late}</div> : <div className="text-[11px] text-faint">{count ? "进行中" : "暂无真实业务记录"}</div>}
              </Link>
            );
          })}
        </div>
      </section>
      <div className="grid gap-3 xl:grid-cols-[1.15fr_.85fr]">
        {mode === "table" ? (
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">经手区域</h2>
            {board.geo.nodes.map((node) => (
              <Link key={node.id} className="flex justify-between border-t border-[var(--card-line)] py-1 text-sm" href={link({ region: node.id, tab: "todo", lens: null })}>{node.name}<span>{node.count} ↘</span></Link>
            ))}
          </section>
        ) : (
          <ChinaGeoMap nodes={board.geo.nodes} flows={board.geo.flows} unassigned={board.geo.unassigned} hrefFor={(region) => link({ region, tab: "todo", lens: null })} />
        )}
        <section className="card flex flex-col justify-center gap-3 p-4">
          <Ring value={board.sla.rate} label="个人 SLA 达标率" tone="ok" />
          <p className="text-[11px] text-faint">{board.sla.rate == null ? "暂无真实业务记录" : "已办任务中未超期的比例"}</p>
          <Link className="text-xs text-muted" href={link({ lens: "done", tab: "done" })}>下钻已办 ↘</Link>
        </section>
      </div>
      <section className="card p-4">
        <h2 className="text-sm font-semibold">AI 风险摘要</h2>
        <p className="text-3xl font-semibold">{totalRisk} <span className="text-sm font-normal text-faint">↘</span></p>
        {!totalRisk ? <p className="text-xs text-muted">暂无真实业务记录</p> : (
          <div className="mt-2 flex flex-wrap gap-3 text-sm">
            <Link href={link({ tab: "todo", lens: null, risk: "HIGH" })}>高风险 {board.riskDist.high} ↘</Link>
            <Link href={link({ tab: "todo", lens: null, risk: "MID" })}>中风险 {board.riskDist.mid} ↘</Link>
            <Link href={link({ tab: "todo", lens: null, risk: "LOW" })}>低风险 {board.riskDist.low} ↘</Link>
          </div>
        )}
      </section>
    </div>
  );
}

function Fine({ board, items, current, tab, lens }: { board: Awaited<ReturnType<typeof workbenchBoard>>; items: ReturnType<typeof filterWorkbench>; current: Record<string, string | undefined>; tab: string; lens?: string }) {
  const tabs = [
    ["todo", "我的待办", board.counts.todo],
    ["done", "我已处理", board.counts.done],
    ["cc", "抄送我的", board.counts.cc],
    ["returned", "我发起的退回", board.counts.returned],
  ] as const;
  const overview = `/m/01${keepQuery(current, { view: "coarse", board: "workbench", lens: null, risk: null, status: null, sla: null, stage: null, region: null, tab: null })}`;
  const lensRows = lens && lens !== "done" ? board.desk.rows.filter((row) => row.lens === lens) : [];
  const showLens = !!lens && lens !== "done";
  const lensLabel = lens ? LENS_LABEL[lens] || lens : "";
  const back = encodeURIComponent(overview);
  return (
    <div className="space-y-3">
      <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--card-line)] bg-[var(--card)] px-3 py-2">
        <Link className="btn btn-ghost" href={overview}>← 返回工作台总览</Link>
        <nav className="text-sm text-muted">工作台总览 / {board.desk.title}{lensLabel ? ` / ${lensLabel}` : ` / ${tabs.find((item) => item[0] === tab)?.[1] || "待办"}`}</nav>
      </div>
      {showLens ? null : (
        <div className="flex flex-wrap gap-2 text-sm">
          {tabs.map(([key, label, count]) => (
            <Link key={key} className={`rounded-full border-b-2 px-3 py-1 ${tab === key ? "border-brand bg-[var(--brand-tint)] text-ink" : "border-transparent text-muted"}`} href={`/m/01${keepQuery(current, { view: "fine", board: "workbench", tab: key, lens: null })}`}>{label} {count}</Link>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-xs">
        {lensLabel ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { lens: null })}`}>{lensLabel} ×</Link> : null}
        {current.risk ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { risk: null })}`}>风险：{current.risk} ×</Link> : null}
        {current.status ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { status: null })}`}>状态：{current.status} ×</Link> : null}
        {current.sla ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { sla: null })}`}>SLA：{current.sla} ×</Link> : null}
        {current.stage ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { stage: null })}`}>阶段：{current.stage} ×</Link> : null}
        {current.region ? <Link className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1" href={`/m/01${keepQuery(current, { region: null })}`}>区域：{regionName(current.region)} ×</Link> : null}
        <Link href={overview}>一键清空</Link>
      </div>
      {showLens ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--brand-tint)] text-muted"><tr>{["事项", "说明", "操作"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}</tr></thead>
            <tbody>
              {lensRows.map((row) => (
                <tr key={row.id} className="border-t border-[var(--card-line)]">
                  <td className="px-2 py-2 font-semibold">{row.title}</td>
                  <td className="px-2 py-2 text-muted">{row.meta}</td>
                  <td className="px-2 py-2"><Link href={`${row.href}${row.href.includes("?") ? "&" : "?"}back=${back}`}>打开个案 →</Link></td>
                </tr>
              ))}
              {!lensRows.length ? <tr><td colSpan={3} className="px-3 py-6 text-muted">暂无真实业务记录</td></tr> : null}
            </tbody>
          </table>
          <p className="px-2 py-2 text-[11px] text-faint">共 {lensRows.length} 条 · 与总览同一快照 {board.dataVersion}</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--brand-tint)] text-muted"><tr>{["事项", "阶段", "来源", "停留", "风险", "SLA", "AI 命中", "操作"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}</tr></thead>
            <tbody>
              {items.slice(0, 20).map((item) => (
                <tr key={item.taskId} className="border-t border-[var(--card-line)]">
                  <td className="px-2 py-2"><div className="font-semibold">{item.title}</div><div className="text-faint">{item.contractNo}</div></td>
                  <td className="px-2 py-2">{item.stageName}</td>
                  <td className="px-2 py-2">{item.fromDept} / {item.fromUser}</td>
                  <td className="px-2 py-2">{item.dwellDays} 天</td>
                  <td className="px-2 py-2">{item.risk === "HIGH" ? "! 高" : item.risk}</td>
                  <td className="px-2 py-2">{item.sla.state === "overdue" || item.sla.state === "severe" ? <span className="text-danger">! 超期 {item.sla.overDays}</span> : item.sla.state === "warn" ? <span className="text-warn">预警</span> : "正常"}</td>
                  <td className="px-2 py-2">{item.aiHits[0] || "—"}</td>
                  <td className="px-2 py-2">{item.contractId ? <Link href={`${item.href}${item.href.includes("?") ? "&" : "?"}back=${back}`}>{item.actions.includes("review") ? "去审查" : "去办理"} →</Link> : null}</td>
                </tr>
              ))}
              {!items.length ? <tr><td colSpan={8} className="px-3 py-6 text-muted">暂无真实业务记录</td></tr> : null}
            </tbody>
          </table>
          <p className="px-2 py-2 text-[11px] text-faint">共 {items.length} 条 · 与总览同一快照 {board.dataVersion}</p>
        </div>
      )}
    </div>
  );
}
