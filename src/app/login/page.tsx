import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { listPublicCenters } from "@/server/auth";
import { resolvePageAuth } from "@/server/page-auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const auth = await resolvePageAuth();
  if (auth.userId && auth.mode === "production") redirect("/m/01");
  const centers = await listPublicCenters();
  const hint = process.env.NODE_ENV === "production" ? undefined : "演示环境密码 Demo#Center2026，使用种子用户邮箱登录。生产环境请立即修改密码。";
  return <LoginForm centers={centers} title="元征合同风控" subtitle="选择组织中心后登录" hint={hint} />;
}
