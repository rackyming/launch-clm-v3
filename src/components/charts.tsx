export function RiskDonut({ high, mid, low }: { high: number; mid: number; low: number }) {
  const parts = [
    { label: "高风险", value: high, color: "#dc2626", hint: "需要优先裁决或闭环" },
    { label: "中风险", value: mid, color: "#d97706", hint: "需要人工核对" },
    { label: "低风险", value: low, color: "#059669", hint: "目前在可控范围" },
  ];
  const sum = parts.reduce((total, part) => total + part.value, 0);
  const total = sum || 1;
  const radius = 42;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0" role="img" aria-label={`风险等级分布，共 ${sum} 项`}>
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="14" />
        {sum
          ? parts.map((part) => {
              const length = (part.value / total) * circ;
              const node = (
                <circle
                  key={part.label}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={part.color}
                  strokeWidth="14"
                  strokeDasharray={`${length} ${circ - length}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              );
              offset += length;
              return node;
            })
          : null}
        <text x="60" y="56" textAnchor="middle" fontSize="18" fontWeight="700" fill="#1C1917">
          {sum}
        </text>
        <text x="60" y="72" textAnchor="middle" fontSize="10" fill="#64748b">
          风险项
        </text>
      </svg>
      <ul className="min-w-[160px] flex-1 space-y-2">
        {parts.map((part) => (
          <li key={part.label} className="flex items-start gap-2 text-sm">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: part.color }} />
            <span>
              <span className="font-semibold text-navy">{part.label}</span>
              <span className="ml-2 tabular-nums">{part.value}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{part.hint}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TierBars({
  counts,
}: {
  counts: { key: string; label: string; value: number; color: string }[];
}) {
  const max = Math.max(1, ...counts.map((item) => item.value));
  const width = 360;
  const height = 168;
  const barWidth = 36;
  const gap = (width - 48) / counts.length;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="K2 金额档分布">
      <line x1="16" y1="124" x2={width - 12} y2="124" stroke="#e2e8f0" />
      {counts.map((item, index) => {
        const barHeight = (item.value / max) * 96;
        const x = 24 + index * gap;
        const y = 124 - barHeight;
        return (
          <g key={item.key}>
            <rect x={x} y={y} width={barWidth} height={Math.max(barHeight, item.value ? 4 : 0)} rx="6" fill={item.color} />
            <text x={x + barWidth / 2} y={y - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="#1C1917">
              {item.value}
            </text>
            <text x={x + barWidth / 2} y={146} textAnchor="middle" fontSize="11" fill="#64748b">
              {item.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
