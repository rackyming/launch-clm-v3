import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authMode, sessionCookieBase, switchCenterDemo } from "@/server/auth";
import { handleApi } from "@/server/router";
import { ensureDefaultCenter, isMultiCenterEnabled } from "@/server/system-config";

const PUBLIC = new Set(["health", "auth/login", "auth/centers"]);

function isPublic(path: string) {
  return PUBLIC.has(path) || path.startsWith("auth/centers/") || path === "dingtalk/callback" || /^dingtalk\/[^/]+\/heartbeat$/.test(path);
}

async function run(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const joined = path.join("/");
  const url = new URL(request.url);
  let body: Record<string, unknown> | undefined;
  let rawBody = "";
  if (request.method !== "GET" && request.method !== "HEAD") {
    rawBody = await request.text();
    if (rawBody) {
      try {
        body = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        body = {};
      }
    } else body = {};
  }
  const headers = Object.fromEntries(request.headers.entries());
  const jar = await cookies();
  const mode = authMode();

  if (joined === "session/switch" && request.method === "POST") {
    if (mode !== "demo") {
      return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "生产模式已关闭免密切换" } }, { status: 403 });
    }
    const userId = String(body?.userId || "");
    const response = NextResponse.json({ ok: true, data: { userId } });
    response.cookies.set("yz_user", userId, { path: "/" });
    response.cookies.set("yz_center", "", { path: "/", maxAge: 0 });
    return response;
  }

  if (joined === "auth/switch-center" && request.method === "POST" && mode === "demo" && !jar.get("yz_session")?.value) {
    try {
      const userId = jar.get("yz_user")?.value;
      if (!userId) {
        return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "未登录" } }, { status: 401 });
      }
      const switched = await switchCenterDemo(userId, String(body?.centerCode || ""));
      const response = NextResponse.json({ ok: true, data: switched });
      response.cookies.set("yz_center", switched.center.code, { path: "/", sameSite: "lax" });
      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : "无权进入该中心";
      const code = "code" in (error as object) ? String((error as { code?: string }).code) : "ERR-SCOPE-001";
      const status = "status" in (error as object) ? Number((error as { status?: number }).status) : 403;
      return NextResponse.json({ ok: false, error: { code, message } }, { status: status || 403 });
    }
  }

  let userId = "";
  let centerId: string | null = null;
  let accessMode: "MEMBER" | "READ" | "SWITCH" = "MEMBER";
  const token = jar.get("yz_session")?.value || null;
  const multiCenter = await isMultiCenterEnabled();

  if (mode === "demo") {
    const cookieUser = jar.get("yz_user")?.value;
    if (!cookieUser && !isPublic(joined)) {
      return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "未登录" } }, { status: 401 });
    }
    userId = cookieUser || "";
    const { prisma } = await import("@/server/db");
    const code = jar.get("yz_center")?.value;
    if (code) {
      const center = await prisma.center.findUnique({ where: { code } });
      centerId = center?.id || null;
    }
  } else if (token) {
    const { resolveSession } = await import("@/server/auth");
    const session = await resolveSession(token);
    if (!session && !isPublic(joined)) {
      return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-007", message: "会话无效或已过期" } }, { status: 401 });
    }
    if (session) {
      userId = session.userId;
      centerId = session.centerId;
      accessMode = session.accessMode;
    }
  } else if (!isPublic(joined)) {
    return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "未登录" } }, { status: 401 });
  }

  if (!multiCenter && !isPublic(joined)) {
    const home = await ensureDefaultCenter();
    centerId = home.id;
    accessMode = "MEMBER";
  }

  const result = await handleApi({
    method: request.method,
    path: joined,
    body,
    query: Object.fromEntries(url.searchParams.entries()),
    userId,
    centerId,
    accessMode,
    sessionToken: token,
    rawBody,
    headers,
  });
  const attachment = result.body.ok && result.body.data && typeof result.body.data === "object" && "attachment" in (result.body.data as object)
    ? (result.body.data as { attachment: boolean; body: string; contentType: string; filename: string })
    : null;
  if (attachment?.attachment) {
    return new NextResponse(attachment.body, {
      status: 200,
      headers: { "content-type": attachment.contentType, "content-disposition": `attachment; filename="${attachment.filename}"` },
    });
  }
  const response = NextResponse.json(result.body, { status: result.status });
  if (result.cookie?.op === "set") {
    response.cookies.set({ name: result.cookie.name, value: result.cookie.value, maxAge: result.cookie.maxAge, ...sessionCookieBase() });
    if (mode === "demo" && result.body.ok && joined === "auth/login") {
      const data = result.body.data as { userId?: string; centerCode?: string };
      if (data.userId) response.cookies.set("yz_user", data.userId, { path: "/" });
      if (data.centerCode) response.cookies.set("yz_center", data.centerCode, { path: "/", sameSite: "lax" });
    }
  } else if (result.cookie?.op === "clear") {
    response.cookies.set({ name: result.cookie.name, value: "", maxAge: 0, ...sessionCookieBase() });
  }
  return response;
}

export const GET = run;
export const POST = run;
export const PUT = run;
