import Link from "next/link";
import { NODES } from "@/domain/catalog";
import type { UiMode } from "@/domain/ui-mode";
import { Avatar } from "./avatar";
import { tierTone, yuan } from "./ui";

export type LedgerCard = {
  id: string;
  contractNo: string;
  name: string;
  statusLabel: string;
  currentNode: string | null;
  counterparty: string;
  tierLabel: string;
  amountTier: string | null;
  approvalAmount: number | null;
  access: string;
  ownerName: string;
  high: number;
  mid: number;
  low: number;
  urgent: boolean;
  categoryL1: string;
};

function nodeLabel(code: string | null) {
  if (!code) return "未进入节点";
  return NODES.find((node) => node.code === code)?.name || code;
}

function money(row: LedgerCard) {
  return row.access === "FULL" ? yuan(row.approvalAmount) : "无金额权";
}

function RiskBadge({ high, mid, low }: { high: number; mid: number; low: number }) {
  if (high > 0) return <span className="tag bg-red-50 text-red-700">高风险 {high}</span>;
  if (mid > 0) return <span className="tag bg-amber-50 text-amber-700">中风险 {mid}</span>;
  return <span className="tag bg-emerald-50 text-emerald-700">{low ? `低风险 ${low}` : "风险平稳"}</span>;
}

export function ContractLedger({ mode, rows }: { mode: UiMode; rows: LedgerCard[] }) {
  if (!rows.length) {
    return <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">没有符合条件的合同。无权合同在查询时已经滤除。</div>;
  }
  if (mode === "table") {
    return (
      <section className="card overflow-x-auto">
        <table className="w-full min-w-[880px] text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-2 py-1.5 font-medium">编号</th>
              <th className="px-2 py-1.5 font-medium">名称</th>
              <th className="px-2 py-1.5 font-medium">相对方</th>
              <th className="px-2 py-1.5 font-medium">金额档</th>
              <th className="px-2 py-1.5 font-medium">金额</th>
              <th className="px-2 py-1.5 font-medium">当前节点</th>
              <th className="px-2 py-1.5 font-medium">风险</th>
              <th className="px-2 py-1.5 font-medium">经办人</th>
              <th className="px-2 py-1.5 font-medium">状态</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-2 py-1.5 text-slate-500">{row.contractNo}</td>
                <td className="px-2 py-1.5 font-medium"><Link className="text-action" href={`/m/03?id=${row.id}`}>{row.name}</Link></td>
                <td className="px-2 py-1.5">{row.counterparty || "—"}</td>
                <td className="px-2 py-1.5"><span className={`tag ${tierTone(row.amountTier)}`}>{row.tierLabel}</span></td>
                <td className="whitespace-nowrap px-2 py-1.5">{money(row)}</td>
                <td className="px-2 py-1.5">{nodeLabel(row.currentNode)}</td>
                <td className="px-2 py-1.5"><RiskBadge high={row.high} mid={row.mid} low={row.low} /></td>
                <td className="px-2 py-1.5">
                  <span className="inline-flex items-center gap-1">
                    <Avatar name={row.ownerName || "经"} size={20} />
                    {row.ownerName || "—"}
                  </span>
                </td>
                <td className="px-2 py-1.5">{row.statusLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <article key={row.id} className="card flex flex-col p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400">{row.contractNo} · {row.categoryL1}</div>
              <Link className="mt-1 block text-base font-semibold leading-6 text-navy hover:text-action" href={`/m/03?id=${row.id}`}>{row.name}</Link>
              <p className="mt-1 text-sm text-slate-500">{row.counterparty || "未登记相对方"}</p>
            </div>
            <RiskBadge high={row.high} mid={row.mid} low={row.low} />
          </div>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <div className="text-xs text-slate-400">审批计价金额</div>
              <div className="text-xl font-semibold text-ink">{money(row)}</div>
            </div>
            <span className={`tag ${tierTone(row.amountTier)}`}>{row.tierLabel}</span>
          </div>
          <div className="mt-3 text-sm text-slate-600">
            <span className="text-xs text-slate-400">当前节点</span>
            <div className="font-medium text-navy">{nodeLabel(row.currentNode)}</div>
            <div className="text-xs text-slate-400">{row.currentNode || "—"} · {row.statusLabel}{row.urgent ? " · 加急" : ""}</div>
          </div>
          <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
            <Avatar name={row.ownerName || "经"} size={36} />
            <div>
              <div className="text-xs text-slate-400">经办人</div>
              <div className="text-sm font-medium">{row.ownerName || "未指定"}</div>
            </div>
            <Link className="btn btn-ghost ml-auto" href={`/m/03?id=${row.id}`}>打开</Link>
          </div>
        </article>
      ))}
    </div>
  );
}
