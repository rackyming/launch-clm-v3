import Link from "next/link";
import { PostButton } from "@/components/client";
import { ChinaGeoMap, Pulse, Ring, Sparkline } from "@/components/tech-viz";
import { ZoomSwitch } from "@/components/zoom-switch";
import { DOMAIN_LABEL, type DomainKey } from "@/domain/six-domains";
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
          <h1 className="text-xl font-semibold text-ink">Boss 端 · 六大业务域全景</h1>
          <p className="text-xs text-muted">顶层透线索 · 下钻有明细 · 个案可直达。数字实时聚合自合同、审批、组织、规则、字段、履约与审计表。</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[var(--brand-tint)] px-2 py-1 text-[11px] text-action">零 Mock · 刚刚更新</span>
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
  const back = encodeURIComponent(`/m/01${keepQuery(current, { view: "coarse", board: "panorama" })}`);
  const moduleOf = (path: string) => `${path}${path.includes("?") ? "&" : "?"}back=${back}`;
  const d = data.domains;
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

      <Domain index={1} title={DOMAIN_LABEL.inflight} source="Contract">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Clue href={link({ domain: "inflight", inflight: "1" })} label="在途总数" value={`${d.inflight.count} 件`} hint={d.inflight.count ? "未结案合同" : "暂无真实业务记录"} spark={d.inflight.spark7.map((point) => point.count)} />
          <Clue href={link({ domain: "inflight", inflight: "1" })} label="在途总金额" value={yuan(d.inflight.amount)} hint="审批金额，缺省取原币金额" spark={d.inflight.spark30.map((point) => point.count)} />
          <Clue href={link({ domain: "inflight", inflight: "1", sla: "overdue" })} label="超期合同" value={`${d.inflight.overdueCount} 件`} hint={d.inflight.overdueCount ? yuan(d.inflight.overdueAmount) : "暂无真实业务记录"} alert={d.inflight.overdueCount > 0} />
          <Clue href={link({ domain: "inflight", inflight: "1", sla: "overdue" })} label="超期金额" value={yuan(d.inflight.overdueAmount)} hint="仅统计在途且超 SLA 的合同" alert={d.inflight.overdueAmount > 0} />
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <div className="mb-1 text-[11px] text-faint">近 7 日新建在途 <span className="text-faint">↘</span></div>
            <Sparkline values={d.inflight.spark7.map((point) => point.count)} />
            <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
              {d.inflight.spark7.map((point) => (
                <Link key={point.day} className="rounded border border-[var(--card-line)] px-1.5 py-0.5" href={link({ domain: "inflight", inflight: "1", day: point.day })}>{point.day.slice(5)} {point.count} ↘</Link>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-faint">近 30 日新建在途 <span className="text-faint">↘</span></div>
            <Sparkline values={d.inflight.spark30.map((point) => point.count)} />
            <p className="mt-1 text-[11px] text-faint">{d.inflight.spark30.filter((point) => point.count).length ? `有记录 ${d.inflight.spark30.filter((point) => point.count).length} 天` : "暂无真实业务记录"}</p>
          </div>
        </div>
        <div className="mt-3 space-y-1">
          {d.inflight.tiers.map((tier) => (
            <Link key={tier.key} href={link({ domain: "inflight", inflight: "1", tier: tier.key })} className="flex items-center gap-2 text-xs">
              <span className="w-16 text-muted">{tier.label}</span>
              <span className="h-2 flex-1 overflow-hidden rounded bg-[var(--brand-tint)]"><i className="block h-2 bg-progress" style={{ width: `${d.inflight.count ? (tier.count / d.inflight.count) * 100 : 0}%` }} /></span>
              <span>{tier.count} · {yuan(tier.amount)} ↘</span>
            </Link>
          ))}
        </div>
      </Domain>

      <Domain index={2} title={DOMAIN_LABEL.pipeline} source="ApprovalInstance / ApprovalTask / ApprovalOpinion">
        {!data.empty ? null : <p className="mb-2 text-sm text-muted">暂无真实业务记录</p>}
        <div className={`grid gap-2 ${mode === "table" ? "" : "lg:grid-cols-5"}`}>
          {d.pipeline.stages.map((stage, index) => (
            <Link key={stage.key} href={link(stage.key === "closed" ? { domain: "pipeline", stage: "closed" } : { domain: "pipeline", stage: stage.key, inflight: "1" })} className="flow-stage relative rounded-lg border border-[var(--card-line)] bg-[var(--card)] px-3 py-3 text-ink">
              <div className="text-xs text-grey"><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: stageColor[index] }} />{index + 1}. {stage.name} <span className="text-faint">↘</span></div>
              <div className="text-2xl font-semibold">{stage.count}</div>
              <div className="text-xs text-muted">{yuan(stage.amount)} · 均停 {stage.avgDwellDays} 天</div>
              <div className="text-[11px] text-faint">积压 {stage.backlog} · 意见 {stage.opinions}</div>
              {stage.overdue ? <span className="absolute right-2 top-2 rounded bg-danger-tint px-1.5 py-0.5 text-[10px] font-bold text-danger">! 超期 {stage.overdue}</span> : null}
            </Link>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-faint">意见合计 {d.pipeline.opinions} 条，来自 ApprovalOpinion。</p>
      </Domain>

      <Domain index={3} title={DOMAIN_LABEL.org} source="Center / CenterOrgScope / LegalEntity / Department / User">
        <div className="mb-3 grid gap-3 md:grid-cols-3">
          <Clue href={link({ domain: "org", inflight: "1", load: "center" })} label="在途中心" value={d.org.centers.length} hint={`组织范围 ${d.org.scopes} 条`} />
          <Clue href={link({ domain: "org", inflight: "1" })} label="部门上榜" value={d.org.departments.length} hint={d.org.departments.length ? "按在途合同数" : "暂无真实业务记录"} />
          <Clue href={link({ domain: "org", inflight: "1" })} label="处理人上榜" value={d.org.assignees.length} hint="正常 / 预警 / 超期" />
        </div>
        <div className="grid gap-3 xl:grid-cols-[1.2fr_.8fr]">
          {mode === "table" ? (
            <section className="card p-3">
              <h3 className="mb-2 text-sm font-semibold">区域分布</h3>
              {data.geo.nodes.map((node) => (
                <Link key={node.id} className="flex justify-between border-t border-[var(--card-line)] py-1 text-sm" href={link({ domain: "org", region: node.id, inflight: "1" })}>{node.name}<span>{node.count} ↘</span></Link>
              ))}
              <p className="mt-2 text-[11px] text-faint">{data.geo.unassigned ? `未归属 ${data.geo.unassigned} 件` : "未归属 0 件"}</p>
            </section>
          ) : (
            <ChinaGeoMap nodes={data.geo.nodes} flows={data.geo.flows} unassigned={data.geo.unassigned} hrefFor={(region) => link({ domain: "org", region, inflight: "1" })} />
          )}
          <div className="space-y-3">
            <Rank title="部门负载" rows={d.org.departments} hrefFor={(id) => link({ domain: "org", deptId: id, inflight: "1" })} />
            <Rank title="核心处理人" rows={d.org.assignees} hrefFor={(id) => link({ domain: "org", assignee: id, inflight: "1" })} />
          </div>
        </div>
      </Domain>

      <Domain index={4} title={DOMAIN_LABEL.rules} source="RuleDef / RiskPackage / RiskItem / NonHitItem / AiFeedback / FormalitySignal">
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Clue href={link({ domain: "rules", inflight: "1", risk: "high" })} label="高风险命中" value={d.rules.high} alert={d.rules.high > 0} hint="未关闭 HIGH / BLOCK" />
          <Clue href={link({ domain: "rules", inflight: "1", risk: "mid" })} label="中风险命中" value={d.rules.mid} hint="未关闭 MID" />
          <Clue href={link({ domain: "rules", inflight: "1", risk: "low" })} label="低风险命中" value={d.rules.low} hint="未关闭 LOW" />
          <Clue href={link({ domain: "rules", inflight: "1", fp: "1" })} label="AI 误报率" value={d.rules.falsePositiveRate == null ? "暂无" : `${d.rules.falsePositiveRate}%`} hint={d.rules.feedbackTotal ? `${d.rules.falsePositives}/${d.rules.feedbackTotal} 条反馈` : "暂无真实业务记录"} />
          <Clue href={moduleOf("/m/19")} label="规则候选回流" value={d.rules.candidates} hint={`风险包 ${d.rules.packages} · 未命中 ${d.rules.nonHits}`} />
          <Clue href={link({ domain: "rules", inflight: "1", formality: "fast" })} label="秒批信号" value={d.rules.fastApprove} hint={`阅读不足 ${d.rules.lowRead}`} alert={d.rules.fastApprove > 0} />
        </div>
        <div className="mt-2 text-xs">
          <Link href={link({ domain: "rules", inflight: "1", formality: "read" })}>阅读不足 {d.rules.lowRead} ↘</Link>
          <span className="mx-2 text-faint">·</span>
          <Link href={moduleOf("/m/17")}>形式化监控模块 ↘</Link>
        </div>
      </Domain>

      <Domain index={5} title={DOMAIN_LABEL.fields} source="ContractField · 18 字段">
        <div className="grid gap-3 lg:grid-cols-[.7fr_1.3fr]">
          <div className="flex items-center justify-center">
            <Ring value={d.fields.highShare} label="高置信占比" />
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Clue href={link({ domain: "fields", band: "high" })} label="高置信字段" value={d.fields.bands.high} hint="≥ 0.85" />
            <Clue href={link({ domain: "fields", band: "mid" })} label="中置信字段" value={d.fields.bands.mid} hint="0.60–0.85" />
            <Clue href={link({ domain: "fields", band: "low" })} label="低置信字段" value={d.fields.bands.low} hint="< 0.60" alert={d.fields.bands.low > 0} />
            <Clue href={link({ domain: "fields", missing: "1" })} label="必填缺失拦截" value={d.fields.missingRequired} hint={d.fields.missingRequired ? "缺必填或 AI 未完成" : "暂无真实业务记录"} alert={d.fields.missingRequired > 0} />
            <Clue href={link({ domain: "fields", band: "low" })} label="低置信合同" value={d.fields.lowContracts} hint={`字段槽位 ${d.fields.slots} · 已抽取 ${d.fields.total}`} alert={d.fields.lowContracts > 0} />
            <Clue href={link({ domain: "fields" })} label="抽取字段总数" value={d.fields.total} hint={d.fields.total ? "来自 ContractField" : "暂无真实业务记录"} />
          </div>
        </div>
      </Domain>

      <Domain index={6} title={DOMAIN_LABEL.closure} source="FinalLock / SealRecord / ArchiveRecord / PerformancePlan / FinanceTxn / PerformanceIssue / MonitoringAlert / AuditEvent">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Clue href={link({ domain: "closure", inflight: "1", seal: "pending" })} moduleHref={moduleOf("/m/09")} label="待用印" value={d.closure.pendingSeal} hint={`有效定稿锁 ${d.closure.finalLocks}`} alert={d.closure.pendingSeal > 0} />
          <Clue href={link({ domain: "closure", inflight: "1", health: "seal" })} moduleHref={moduleOf("/m/10")} label="归档逾期" value={d.closure.archiveOverdue} hint={d.closure.archiveOverdue ? "截止已过或签署阶段未归档" : "暂无真实业务记录"} alert={d.closure.archiveOverdue > 0} />
          <Clue href={link({ domain: "closure", inflight: "1", health: "finance" })} moduleHref={moduleOf("/m/11")} label="履约收付异常" value={d.closure.financeAbnormal} hint="异常收付、未关闭问题或逾期计划" alert={d.closure.financeAbnormal > 0} />
          <Clue href={link({ domain: "closure", health: "party" })} moduleHref={moduleOf("/m/13")} label="相对方资信预警" value={d.closure.partyAlerts} hint="未关闭的 MonitoringAlert" alert={d.closure.partyAlerts > 0} />
          <Clue href={moduleOf("/m/25")} label="今日审计事件" value={d.closure.auditToday} hint={d.closure.auditToday ? "AuditEvent 当日计数" : "暂无真实业务记录"} />
          <Clue href={moduleOf("/m/25?result=BLOCKED")} label="越权拦截" value={d.closure.deniedToday} hint="今日拒绝或阻断" alert={d.closure.deniedToday > 0} />
        </div>
      </Domain>
    </div>
  );
}

function Domain({ index, title, source, children }: { index: number; title: string; source: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink"><span className="mr-1 text-faint">{index}</span>{title}</h2>
        <span className="text-[11px] text-faint">{source}</span>
      </div>
      <div className="card p-3">{children}</div>
    </section>
  );
}

function Clue({ href, label, value, hint, alert, spark, moduleHref }: { href: string; label: string; value: number | string; hint?: string; alert?: boolean; spark?: number[]; moduleHref?: string }) {
  return (
    <div className="rounded-lg border border-[var(--card-line)] bg-[var(--card)] p-3">
      <Link href={href} className="block">
        <div className="flex items-center justify-between text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">{alert ? <span className="text-danger">!</span> : <Pulse />}{label}</span>
          <span className="text-faint">↘</span>
        </div>
        <div className="mt-1 text-2xl font-semibold text-ink">{value}</div>
        {spark ? <Sparkline values={spark} /> : null}
        {hint ? <div className="mt-1 text-[11px] text-faint">{hint}</div> : null}
      </Link>
      {moduleHref ? <Link className="mt-1 inline-block text-[11px] text-muted" href={moduleHref}>模块明细 ↘</Link> : null}
    </div>
  );
}

function Rank({ title, rows, hrefFor }: { title: string; rows: { id: string; name: string; total: number; normal: number; warn: number; overdue: number }[]; hrefFor: (id: string) => string }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {!rows.length ? <p className="text-sm text-muted">暂无真实业务记录</p> : rows.map((row) => {
        const total = Math.max(1, row.total);
        return (
          <Link key={row.id} href={hrefFor(row.id)} className="mb-2 block">
            <div className="flex justify-between text-xs"><span>{row.name}</span><span className="text-muted">{row.total} ↘</span></div>
            <div className="mt-1 flex h-2 overflow-hidden rounded bg-[var(--brand-tint)]">
              <i style={{ width: `${(row.normal / total) * 100}%` }} className="bg-ok" />
              <i style={{ width: `${(row.warn / total) * 100}%` }} className="bg-warn" />
              <i style={{ width: `${(row.overdue / total) * 100}%` }} className="bg-danger" />
            </div>
          </Link>
        );
      })}
      <p className="text-[11px] text-faint">正常 · 预警 · 超期</p>
    </section>
  );
}

async function Fine({ userId, query, current }: { userId: string; query: BoardQuery; current: Record<string, string | undefined> }) {
  const data = await panoramaContracts(userId, query);
  const domain = query.domain && query.domain in DOMAIN_LABEL ? DOMAIN_LABEL[query.domain as DomainKey] : "";
  const chips = [
    domain ? ["domain", domain] : null,
    query.stage ? ["stage", `阶段：${query.stage}`] : null,
    query.sla ? ["sla", `状态：${query.sla === "overdue" ? "仅看超期" : query.sla}`] : null,
    query.assignee ? ["assignee", "处理人"] : null,
    query.deptId ? ["deptId", "部门"] : null,
    query.centerId ? ["centerId", "中心"] : null,
    query.tier ? ["tier", `金额档：${query.tier}`] : null,
    query.risk ? ["risk", `风险：${query.risk}`] : null,
    query.bucket ? ["bucket", "低置信"] : null,
    query.band ? ["band", `置信度：${query.band}`] : null,
    query.health ? ["health", `健康：${query.health}`] : null,
    query.backlog ? ["backlog", "积压"] : null,
    query.inflight ? ["inflight", "在途"] : null,
    query.fp ? ["fp", "误报合同"] : null,
    query.formality ? ["formality", query.formality === "fast" ? "秒批" : "阅读不足"] : null,
    query.missing ? ["missing", "必填缺失"] : null,
    query.seal ? ["seal", "待用印"] : null,
    query.day ? ["day", `日期：${query.day}`] : null,
    query.region ? ["region", `区域：${regionName(query.region)}`] : null,
  ].filter((item): item is [string, string] => !!item);
  const overview = `/m/01${keepQuery(current, { view: "coarse", board: "panorama", stage: null, sla: null, assignee: null, deptId: null, risk: null, bucket: null, band: null, health: null, backlog: null, inflight: null, fp: null, formality: null, missing: null, seal: null, day: null, domain: null, q: null, page: null, region: null })}`;
  return (
    <div className="space-y-3">
      <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--card-line)] bg-[var(--card)] px-3 py-2">
        <Link className="btn btn-ghost" href={overview}>← 返回全局总览</Link>
        <nav className="text-sm text-muted">全局总览{domain ? ` / ${domain}` : ""}{chips.length ? ` / ${chips.map((chip) => chip[1]).join(" / ")}` : ""} · {data.total} 件</nav>
      </div>
      {data.stale ? <p className="rounded bg-warn-tint px-3 py-2 text-xs text-warn-text">数据已更新，请刷新。</p> : null}
      <div className="flex flex-wrap gap-2 text-xs">
        {chips.map((chip) => (
          <Link key={chip[0]} className="rounded-full border border-[var(--card-line)] bg-[var(--brand-tint)] px-2 py-1 text-ink" href={`/m/01${keepQuery(current, { [chip[0]]: null, view: "fine", board: "panorama" })}`}>{chip[1]} ×</Link>
        ))}
        {chips.length ? <Link className="text-muted" href={overview.replace("view=coarse", "view=fine")}>一键清空</Link> : null}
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
          <thead className="bg-[var(--brand-tint)] text-muted"><tr>{["合同", "中心 / 部门", "金额", "阶段", "处理人", "停留 / SLA", "风险 / 置信", "操作"].map((head) => <th key={head} className="px-2 py-2 font-medium">{head}</th>)}</tr></thead>
          <tbody>
            {data.items.map((row) => (
              <tr key={row.contractId} className="border-t border-[var(--card-line)]">
                <td className="px-2 py-2"><div className="font-semibold">{row.name}</div><div className="text-faint">{row.contractNo} · {row.counterparty}</div></td>
                <td className="px-2 py-2">{row.centerName}<div className="text-faint">{row.departmentName}</div></td>
                <td className="px-2 py-2">{yuan(row.amount)}<div className="text-faint">{row.amountTier || "未分档"}</div></td>
                <td className="px-2 py-2">{row.stageName}<div className="text-faint">{row.nodeName}</div></td>
                <td className="px-2 py-2">{row.assigneeName}</td>
                <td className="px-2 py-2">{row.dwellDays} 天 {row.state === "overdue" || row.state === "severe" ? <span className="rounded bg-danger-tint px-1 text-danger">! 超期 {row.overdueDays}</span> : row.state === "warn" ? <span className="text-warn">预警</span> : <span className="text-ok">正常</span>}</td>
                <td className="px-2 py-2">{row.highOpen ? <span className="text-danger">! {row.highOpen} 未处置</span> : "0"}<div className="text-faint">{row.minConfidence == null ? "无抽取" : `AI ${(row.minConfidence * 100).toFixed(0)}%`}</div></td>
                <td className="px-2 py-2"><div className="flex gap-1"><Link className="btn btn-ghost" href={`/m/03?id=${row.contractId}&back=${encodeURIComponent(`/m/01${keepQuery(current, { view: "fine", board: "panorama" })}`)}`}>合同详情</Link>{row.taskId ? <PostButton url={`/api/v3/approvals/${row.contractId}/urge`} payload={{ taskId: row.taskId }} label="一键催办" /> : null}</div></td>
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
