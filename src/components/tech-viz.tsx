import { REGIONS } from "@/domain/geo";

export function Pulse() {
  return <i className="pulse-dot inline-block h-2 w-2 rounded-full bg-progress" aria-hidden />;
}

export function Sparkline({ values }: { values: number[] }) {
  const series = values.length ? values : [0, 0, 0, 0, 0, 0, 0];
  const max = Math.max(1, ...series);
  const width = 76;
  const height = 22;
  const points = series.map((value, index) => {
    const x = (index / Math.max(1, series.length - 1)) * width;
    const y = height - 2 - (value / max) * (height - 4);
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-6 w-20 text-progress" aria-hidden>
      <polyline fill="none" stroke="currentColor" strokeWidth="1.4" points={points} />
    </svg>
  );
}

export function Ring({ value, label, tone = "progress" }: { value: number | null; label: string; tone?: "progress" | "ok" }) {
  const shown = value == null ? null : Math.max(0, Math.min(100, value));
  const radius = 15;
  const circ = 2 * Math.PI * radius;
  const dash = shown == null ? 0 : (shown / 100) * circ;
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 40 40" className="h-10 w-10">
        <circle cx="20" cy="20" r={radius} fill="none" stroke="var(--card-line)" strokeWidth="3" />
        <circle cx="20" cy="20" r={radius} fill="none" stroke={tone === "ok" ? "var(--ok)" : "var(--progress)"} strokeWidth="3" strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" transform="rotate(-90 20 20)" />
      </svg>
      <div>
        <div className="text-sm font-semibold text-ink">{shown == null ? "暂无" : `${shown}%`}</div>
        <div className="text-[11px] text-faint">{label}</div>
      </div>
    </div>
  );
}

const OUTLINE = "M48 18 L62 12 L74 16 L86 14 L92 24 L84 32 L90 42 L82 52 L88 66 L76 78 L64 84 L52 78 L46 86 L34 80 L28 68 L18 62 L14 48 L22 36 L16 26 L30 22 Z";

export function ChinaGeoMap({
  nodes,
  flows,
  unassigned,
  hrefFor,
}: {
  nodes: { id: string; name: string; x: number; y: number; count: number }[];
  flows: { from: string; to: string; count: number }[];
  unassigned: number;
  hrefFor: (regionId: string) => string;
}) {
  const placed = nodes.length ? nodes : REGIONS.map((region) => ({ ...region, count: 0 }));
  const byId = new Map(placed.map((node) => [node.id, node]));
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">区域分布</h2>
        <span className="inline-flex items-center gap-1 text-[11px] text-faint"><Pulse /> 实时</span>
      </div>
      <svg viewBox="0 0 100 100" className="h-56 w-full" role="img" aria-label="合同区域分布">
        <path d={OUTLINE} fill="none" stroke="var(--card-line)" strokeWidth="0.8" />
        {flows.map((flow) => {
          const from = byId.get(flow.from);
          const to = byId.get(flow.to);
          if (!from || !to || !flow.count) return null;
          return <line key={`${flow.from}-${flow.to}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--progress)" strokeWidth="0.45" opacity="0.75" />;
        })}
        {placed.map((node) => (
          <a key={node.id} href={hrefFor(node.id)}>
            <circle cx={node.x} cy={node.y} r={node.count ? Math.min(3.4, 1.3 + Math.sqrt(node.count)) : 1.15} fill={node.count ? "var(--progress)" : "var(--faint)"} />
            <text x={node.x + 2.2} y={node.y + 1} fontSize="3.1" fill="var(--muted)">{node.name} {node.count}</text>
          </a>
        ))}
      </svg>
      <p className="text-[11px] text-faint">{unassigned ? `未归属区域 ${unassigned} 件，未画在地图上。` : "各区域数字为权限范围内的真实合同数，0 表示当前没有记录。"}</p>
    </section>
  );
}
