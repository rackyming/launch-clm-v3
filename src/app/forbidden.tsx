import Link from "next/link";

export default function Forbidden() {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4">
      <div className="card max-w-md p-6 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FEF2F2] text-xl font-bold text-[#DC2626]">!</div>
        <h1 className="mt-3 text-lg font-semibold text-ink">403 无权访问</h1>
        <p className="mt-2 text-sm text-muted">当前账号没有这个模块的读取权限。如需开通，请联系管理员。</p>
        <Link className="btn btn-primary mt-4" href="/m/01">返回我的工作台</Link>
      </div>
    </div>
  );
}
