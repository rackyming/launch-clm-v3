import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { handleApi } from "@/server/router";

async function run(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const joined = path.join("/");
  const url = new URL(request.url);
  let body: Record<string, unknown> | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  }
  if (joined === "session/switch" && request.method === "POST") {
    const userId = String(body?.userId || "");
    const response = NextResponse.json({ ok: true, data: { userId } });
    response.cookies.set("yz_user", userId, { path: "/" });
    return response;
  }
  const jar = await cookies();
  const userId = jar.get("yz_user")?.value || "user-li";
  const result = await handleApi({
    method: request.method,
    path: joined,
    body,
    query: Object.fromEntries(url.searchParams.entries()),
    userId,
  });
  return NextResponse.json(result.body, { status: result.status });
}

export const GET = run;
export const POST = run;
export const PUT = run;
