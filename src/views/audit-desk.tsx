import Link from "next/link";
import { queryAuditLogs } from "@/server/audit-query";
import { Ops } from "./ops";

export async function AuditDesk({ userId, query }: { userId: string; query: Record<string, string | undefined> }) {
  if (query.tab === "ops") return <Ops userId={userId} />;
  let data: Awaited<ReturnType<typeof queryAuditLogs>> | null = null;
  let denied = "";
  try {
    data = await queryAuditLogs(userId, query);
  } catch (error) {
    denied = error instanceof Error ? error.message : "无权查询";
  }
  const hourMax = Math.max(1, ...(data?.stats.hourly || [1]));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-action">M-25 操作审计日志 · GET /api/v3/audit-logs</div>
          <h1 className="text-xl font-semibold">操作与审计日志</h1>
          <p className="text-xs text-muted">只追加、不可删改。导出行为本身写入审计。</p>
        </div>
        <div className="flex gap-2">
          <Link className="btn btn-ghost" href="/m/25?tab=ops">运维监控</Link>
          <a className="btn btn-ghost" href={`/api/v3/audit-logs/export?format=csv&${new URLSearchParams(clean(query)).toString()}`}>导出 CSV</a>
          <a className="btn btn-primary" href={`/api/v3/audit-logs/export?format=xls&${new URLSearchParams(clean(query)).toString()}`}>导出 Excel</a>
        </div>
      </div>
      {denied ? <p className="card p-4 text-sm text-[#B91C1C]">! {denied}</p> : null}
      <form className="card grid gap-2 p-3 md:grid-cols-6" action="/m/25">
        <input className="field" name="actorId" placeholder="操作人 ID" defaultValue={query.actorId || ""} />
        <input className="field" name="from" placeholder="开始 ISO" defaultValue={query.from || ""} />
        <input className="field" name="to" placeholder="结束 ISO" defaultValue={query.to || ""} />
        <select className="field" name="result" defaultValue={query.result || ""}><option value="">全部结果</option><option value="SUCCESS">成功</option><option value="FAILED">失败</option><option value="BLOCKED">拦截</option></select>
        <input className="field" name="q" placeholder="关键词" defaultValue={query.q || ""} />
        <button className="btn btn-primary" type="submit">查询</button>
        <div className="md:col-span-6 flex flex-wrap gap-2 text-xs">
          {(data?.categories || []).map((item) => {
            const selected = (query.categories || "").split(",").includes(item.key);
            const next = selected ? (query.categories || "").split(",").filter((key) => key && key !== item.key).join(",") : [query.categories, item.key].filter(Boolean).join(",");
            return <Link key={item.key} className={`rounded-full border px-2 py-1 ${selected ? "border-[#D1D5DB] bg-[#F3F4F6] text-ink" : "border-transparent text-muted"}`} href={`/m/25?categories=${next}`}>{item.label}</Link>;
          })}
          <Link href="/m/25">重置</Link>
        </div>
      </form>
      {data ? (
        <>
          <div className="grid gap-2 md:grid-cols-4">
            <Metric label="今日操作" value={data.stats.today} />
            <Metric label="登录 / 失败" value={`${data.stats.loginOk} / ${data.stats.loginFail}`} />
            <Metric label="越权拦截" value={data.stats.denied} alert />
            <Metric label="权限 / 配置变更" value={data.stats.permConfig} />
          </div>
          <div className="card flex h-24 items-end gap-1 p-3">
            {data.stats.hourly.map((value, hour) => <div key={hour} title={`${hour}时 ${value}`} className="flex-1 rounded-sm bg-grey" style={{ height: `${Math.max(4, (value / hourMax) * 100)}%` }} />)}
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F5F5] text-muted"><tr>{["时间", "操作人", "动作", "对象", "详情", "IP", "结果"].map((head) => <th key={head} className="px-2 py-2">{head}</th>)}</tr></thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} className="border-t border-line">
                    <td className="px-2 py-2">{item.createdAt.slice(0, 19).replace("T", " ")}</td>
                    <td className="px-2 py-2">{item.actor.name}<div className="text-faint">{item.actor.kind || item.actor.role}</div></td>
                    <td className="px-2 py-2"><span className="rounded bg-[#F3F4F6] px-1 text-ink">{item.categoryLabel}</span> {item.action}</td>
                    <td className="px-2 py-2">{item.objectType} {item.objectId}</td>
                    <td className="px-2 py-2">{item.detail}</td>
                    <td className="px-2 py-2">{item.ip || "—"}</td>
                    <td className="px-2 py-2">{item.result === "BLOCKED" ? <span className="text-[#DC2626]">! 拦截</span> : item.result === "FAILED" ? "失败" : <span className="text-[#059669]">成功</span>}<div><Link className="text-action" href={`/m/25?id=${item.id}`}>Diff</Link></div></td>
                  </tr>
                ))}
                {!data.items.length ? <tr><td colSpan={7} className="px-3 py-6 text-muted">暂无真实业务记录</td></tr> : null}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">共 {data.total} 条 · 第 {data.page} / {Math.max(1, Math.ceil(data.total / data.pageSize))} 页 · 日志只追加不可删除</p>
          {query.id ? <Diff id={query.id} userId={userId} /> : null}
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value, alert }: { label: string; value: number | string; alert?: boolean }) {
  return <div className="card p-3"><div className="text-xs text-muted">{alert ? <span className="text-danger">! </span> : null}{label}</div><div className="text-xl font-semibold">{value}</div></div>;
}

async function Diff({ id, userId }: { id: string; userId: string }) {
  const { auditLogDetail } = await import("@/server/audit-query");
  const row = await auditLogDetail(userId, id).catch(() => null);
  if (!row) return null;
  return (
    <aside className="card p-4 text-xs">
      <div className="font-semibold">{row.seq}</div>
      <p className="text-muted">{row.reason || "无变更原因"} · {row.userAgent || ""}</p>
      <pre className="mt-2 overflow-auto rounded bg-navy p-3 text-sidebar-text">{row.diff.map((line) => `${line.op === "remove" ? "-" : "+"} ${line.path}: ${line.from ?? ""} → ${line.to ?? ""}`).join("\n") || "无前后差异"}</pre>
    </aside>
  );
}

function clean(query: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => !!entry[1] && entry[0] !== "tab" && entry[0] !== "id"));
}
