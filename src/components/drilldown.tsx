import Link from "next/link";
import { Sparkline } from "@/components/tech-viz";

const toneDot: Record<string, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  danger: "bg-danger",
  progress: "bg-progress",
  muted: "bg-grey",
};

export function DrilldownLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={`group inline-flex cursor-pointer items-center gap-1 underline-offset-2 hover:underline ${className}`}>
      <span>{children}</span>
      <span className="text-[11px] text-faint group-hover:text-ink" aria-hidden>↘</span>
    </Link>
  );
}

export function DrilldownMetric({
  href,
  label,
  value,
  hint,
  tone = "muted",
  alert = false,
  spark,
}: {
  href: string;
  label: string;
  value: number | string;
  hint?: string;
  tone?: "ok" | "warn" | "danger" | "progress" | "muted";
  alert?: boolean;
  spark?: number[];
}) {
  return (
    <Link href={href} className="card group relative block cursor-pointer p-3 transition hover:-translate-y-0.5 hover:bg-canvas">
      <span className="absolute right-2 top-2 text-[11px] text-faint group-hover:text-ink" aria-hidden>↘</span>
      <div className="flex items-center gap-1 text-[11px] text-muted">
        <i className={`inline-block h-1.5 w-1.5 rounded-full ${toneDot[tone]}`} />
        {alert ? <span className="text-danger">!</span> : null}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-ink">{value}</div>
      {spark ? <Sparkline values={spark} /> : null}
      {hint ? <div className="mt-1 text-[11px] text-faint">{hint}</div> : null}
    </Link>
  );
}

export function DrilldownBreadcrumb({
  items,
}: {
  items: { label: string; href?: string }[];
}) {
  const back = [...items].reverse().find((item) => item.href);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {back?.href ? <Link className="btn btn-ghost" href={back.href}>← 返回上层</Link> : null}
      <nav className="flex flex-wrap items-center gap-1">
        {items.map((item, index) => (
          <span key={`${item.label}-${index}`} className="inline-flex items-center gap-1">
            {index ? <span className="text-faint">/</span> : null}
            {item.href ? <Link className="hover:underline" href={item.href}>{item.label}</Link> : <span className="text-ink">{item.label}</span>}
          </span>
        ))}
      </nav>
    </div>
  );
}

export function DrilldownChips({
  chips,
  clearHref,
}: {
  chips: { label: string; href: string }[];
  clearHref: string;
}) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {chips.map((chip) => (
        <Link key={chip.label} href={chip.href} className="rounded-full border border-[#D1D5DB] bg-[#F3F4F6] px-2 py-1 text-ink">
          {chip.label} ×
        </Link>
      ))}
      <Link href={clearHref} className="text-muted hover:underline">一键清空</Link>
    </div>
  );
}
