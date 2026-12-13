"use client";

import Link from "next/link";
import { useEffect } from "react";
export function ZoomSwitch({ view, coarseHref, fineHref, moduleCode }: { view: "coarse" | "fine"; coarseHref: string; fineHref: string; moduleCode: string }) {
  useEffect(() => {
    localStorage.setItem(`yz.zoom.${moduleCode}`, view);
    document.cookie = `yz_zoom=${view}; path=/; max-age=31536000`;
    fetch("/api/v3/me/ui-mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ zoom: view }) }).catch(() => undefined);
  }, [moduleCode, view]);
  return (
    <div className="inline-flex rounded-lg border border-line bg-[var(--card)] p-0.5 text-xs font-semibold">
      <Link href={coarseHref} className={`rounded-md border-b-2 px-3 py-1.5 ${view === "coarse" ? "border-brand bg-[var(--brand-tint)] text-ink" : "border-transparent text-muted"}`}>总览（粗）</Link>
      <Link href={fineHref} className={`rounded-md border-b-2 px-3 py-1.5 ${view === "fine" ? "border-brand bg-[var(--brand-tint)] text-ink" : "border-transparent text-muted"}`}>明细（细）</Link>
    </div>
  );
}
