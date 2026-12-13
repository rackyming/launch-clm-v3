"use client";

import { useEffect, useState } from "react";
import { UI_MODE_COOKIE, UI_MODE_STORAGE_KEY, type UiMode } from "@/domain/ui-mode";

function writeDeviceMode(mode: UiMode) {
  window.localStorage.setItem(UI_MODE_STORAGE_KEY, mode);
  document.cookie = `${UI_MODE_COOKIE}=${mode}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function ModeToggle({ mode }: { mode: UiMode }) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (stored === "visual" || stored === "table") {
      if (stored !== mode) {
        document.cookie = `${UI_MODE_COOKIE}=${stored}; Path=/; Max-Age=31536000; SameSite=Lax`;
        window.location.reload();
      }
      return;
    }
    window.localStorage.setItem(UI_MODE_STORAGE_KEY, mode);
  }, [mode]);

  async function choose(next: UiMode) {
    if (next === mode || busy) return;
    setBusy(true);
    writeDeviceMode(next);
    try {
      await fetch("/api/v3/me/ui-mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: next }),
      });
    } catch {
      // The device copy still switches. The account field retries on the next successful save.
    }
    window.location.reload();
  }

  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-line bg-white p-1 shadow-sm" role="group" aria-label="图形化强模式与表格模式切换" data-testid="ui-mode-toggle">
      <button
        type="button"
        className={`rounded-full px-3 py-1 text-xs font-semibold ${mode === "visual" ? "border-b-2 border-brand bg-[#F3F4F6] text-ink" : "border-b-2 border-transparent text-slate-600 hover:bg-slate-50"}`}
        aria-pressed={mode === "visual"}
        disabled={busy}
        onClick={() => choose("visual")}
      >
        图形化强模式
      </button>
      <button
        type="button"
        className={`rounded-full px-3 py-1 text-xs font-semibold ${mode === "table" ? "border-b-2 border-brand bg-[#F3F4F6] text-ink" : "border-b-2 border-transparent text-slate-600 hover:bg-slate-50"}`}
        aria-pressed={mode === "table"}
        disabled={busy}
        onClick={() => choose("table")}
      >
        表格模式
      </button>
    </div>
  );
}
