"use client";

import Link from "next/link";
import { useEffect } from "react";

const KEY = "yz-list-scroll";

export function RememberLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={className}
      onClick={() => {
        sessionStorage.setItem(KEY, JSON.stringify({ href: `${location.pathname}${location.search}`, y: window.scrollY }));
      }}
    >
      {children}
    </Link>
  );
}

export function RestoreScroll() {
  useEffect(() => {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as { href?: string; y?: number };
      if (saved.href === `${location.pathname}${location.search}` && typeof saved.y === "number") window.scrollTo(0, saved.y);
    } catch {
      sessionStorage.removeItem(KEY);
    }
  }, []);
  return null;
}

export function DrillHeader({ eyebrow, title, back, meta }: { eyebrow?: string; title: string; back?: string; meta?: string }) {
  return (
    <div className="mb-3">
      {back ? (
        <Link className="btn btn-ghost mb-2" href={back} onClick={() => sessionStorage.setItem(KEY, JSON.stringify({ href: back, y: Number(sessionStorage.getItem("yz-case-y") || 0) }))}>
          ← 返回上层
        </Link>
      ) : null}
      {eyebrow ? <div className="text-xs font-semibold text-action">{eyebrow}</div> : null}
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      {meta ? <p className="text-xs text-muted">{meta}</p> : null}
    </div>
  );
}
