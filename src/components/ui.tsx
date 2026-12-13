export function yuan(n?: number | null) {
  if (n == null) return "—";
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export function tierTone(tier?: string | null) {
  if (tier === "GE_500K" || tier === "50万+") return "text-red-700 bg-red-50 ring-1 ring-red-200";
  if (tier === "MID_100K_500K" || tier === "10-50万") return "text-amber-700 bg-amber-50 ring-1 ring-amber-200";
  if (tier === "LT_100K" || tier === "<10万") return "text-emerald-700 bg-emerald-50 ring-1 ring-emerald-200";
  return "text-slate-600 bg-slate-50 ring-1 ring-slate-200";
}

export function levelTone(level?: string) {
  if (level === "HIGH" || level === "BLOCK") return "text-red-700 bg-red-50";
  if (level === "MID") return "text-amber-700 bg-amber-50";
  if (level === "LOW") return "text-emerald-700 bg-emerald-50";
  return "text-slate-600 bg-slate-100";
}

export function levelLabel(level?: string) {
  if (level === "HIGH" || level === "BLOCK") return level === "BLOCK" ? "阻断" : "高风险";
  if (level === "MID") return "中风险";
  if (level === "LOW") return "低风险";
  return level || "";
}

export function Metric({ label, value, hint, tone = "text-ink" }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="card px-4 py-3 min-h-[108px]">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-2 text-[32px] leading-none font-semibold tracking-tight ${tone}`}>{value}</div>
      {hint ? <div className="mt-2 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

export function Section({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-navy">{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">{text}</div>;
}
