import { DrilldownBreadcrumb, DrilldownMetric } from "@/components/drilldown";
import { RememberLink, RestoreScroll } from "@/components/drill-header";
import { loadModuleDrill } from "@/server/module-drill";

export async function ModuleDrillView({
  userId,
  code,
  query,
}: {
  userId: string;
  code: string;
  query: Record<string, string | undefined>;
}) {
  if (query.id) return null;
  const frame = await loadModuleDrill(userId, code, query.drill);
  const back = query.back ? decodeURIComponent(query.back) : "";
  const showList = Boolean(query.drill);
  return (
    <div className="mb-4 space-y-3">
      {back ? <DrilldownBreadcrumb items={[{ label: "上层", href: back }, { label: frame.title }]} /> : null}
      {!query.id ? (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-xs text-grey">{frame.title}</div>
              <p className="text-[11px] text-faint">汇总数字来自当前权限范围内的业务表。带 ↘ 的格子进入明细，明细再进入个案。</p>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
            {frame.metrics.map((metric) => (
              <DrilldownMetric key={metric.key} href={metric.href} label={metric.label} value={metric.value} hint={metric.hint} tone={metric.tone} spark={metric.spark} alert={metric.tone === "danger" && Number(metric.value) > 0} />
            ))}
          </div>
        </>
      ) : null}
      {showList ? (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs">
            <DrilldownBreadcrumb items={[{ label: "模块总览", href: `/m/${code}` }, { label: query.drill || "明细" }]} />
          </div>
          <RestoreScroll />
          <ul className="divide-y divide-line">
            {frame.rows.map((row) => (
              <li key={row.id}>
                <RememberLink href={row.href} className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-canvas">
                  <span>
                    <span className="font-medium text-ink">{row.title}</span>
                    <span className="mt-0.5 block text-[11px] text-faint">{row.meta}</span>
                  </span>
                  <span className="text-faint">→</span>
                </RememberLink>
              </li>
            ))}
            {!frame.rows.length ? <li className="px-3 py-6 text-sm text-muted">暂无真实业务记录</li> : null}
          </ul>
        </section>
      ) : null}
      {query.case ? <p className="text-xs text-muted">个案 {query.case} 已在当前列表定位。返回上层可回到筛选前的汇总。</p> : null}
    </div>
  );
}
