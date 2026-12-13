import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { resolveCenterLogin } from "@/server/auth";
import { resolvePageAuth } from "@/server/page-auth";

export const dynamic = "force-dynamic";

export default async function CenterLoginPage({ params }: { params: Promise<{ centerCode: string }> }) {
  const { centerCode } = await params;
  const gate = await resolveCenterLogin(centerCode);
  if (gate.kind === "single") redirect("/login");
  const auth = await resolvePageAuth();
  if (auth.userId && auth.mode === "production" && auth.center?.code === centerCode) redirect("/m/01");
  if (gate.kind === "missing") {
    return <div className="grid min-h-screen place-items-center text-sm text-slate-500">中心不存在或已停用。</div>;
  }
  const center = gate.center;
  const hint = process.env.NODE_ENV === "production" ? undefined : "演示环境密码 Demo#Center2026。仅能登录已归属或已获跨中心授权的中心。";
  return <LoginForm centers={[center]} fixedCode={center.code} multiCenter title={center.brandTitle} subtitle={center.brandSubtitle} hint={hint} />;
}
