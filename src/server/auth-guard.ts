export function assertSafeAuthMode(env: NodeJS.ProcessEnv = process.env) {
  if (env.NEXT_PHASE === "phase-production-build") return;
  if (env.NODE_ENV === "production" && env.AUTH_MODE === "demo") {
    throw new Error("拒绝启动：NODE_ENV=production 时不允许 AUTH_MODE=demo，以免无 Cookie 免登录进入系统");
  }
}
