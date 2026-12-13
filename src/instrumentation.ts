export async function register() {
  const { assertSafeAuthMode } = await import("./server/auth-guard");
  assertSafeAuthMode();
}
