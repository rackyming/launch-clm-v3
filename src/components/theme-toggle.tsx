"use client";

import { useEffect, useState } from "react";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = window.localStorage.getItem("yz.theme") === "dark" ? "dark" : "light";
    setTheme(saved);
    document.documentElement.dataset.theme = saved;
    document.documentElement.classList.toggle("dark", saved === "dark");
  }, []);

  function choose(next: "light" | "dark") {
    setTheme(next);
    window.localStorage.setItem("yz.theme", next);
    document.documentElement.dataset.theme = next;
    document.documentElement.classList.toggle("dark", next === "dark");
  }

  return (
    <div className="inline-flex rounded-md border border-line p-0.5 text-[11px]" role="group" aria-label="浅色或深色科技模式">
      <button type="button" className={`rounded px-2 py-1 ${theme === "light" ? "border-b-2 border-brand bg-[var(--brand-tint)] text-ink" : "text-muted"}`} onClick={() => choose("light")}>浅色</button>
      <button type="button" className={`rounded px-2 py-1 ${theme === "dark" ? "border-b-2 border-brand text-ink" : "text-muted"}`} onClick={() => choose("dark")}>深色科技</button>
    </div>
  );
}
