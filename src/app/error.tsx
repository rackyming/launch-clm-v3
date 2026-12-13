"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card m-6 space-y-3 p-6">
      <h1 className="text-lg font-semibold">页面没有加载完成</h1>
      <p className="text-sm text-muted">{error.message || "请稍后重试。如果刚提交审批，结论不会因为这次显示失败而重复写入。"}</p>
      <button className="btn btn-primary" type="button" onClick={reset}>重试</button>
    </div>
  );
}
