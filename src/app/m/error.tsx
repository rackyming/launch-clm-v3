"use client";

export default function ModuleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card space-y-3 p-6">
      <h1 className="text-lg font-semibold">这个模块暂时打不开</h1>
      <p className="text-sm text-muted">{error.message || "请重试，或返回工作台。"}</p>
      <button className="btn btn-primary" type="button" onClick={reset}>重试</button>
    </div>
  );
}
