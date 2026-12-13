import { NextResponse, type NextRequest } from "next/server";

function isPublic(pathname: string) {
  if (pathname === "/login" || pathname.startsWith("/login/")) return true;
  if (/^\/c\/[^/]+\/login\/?$/.test(pathname)) return true;
  if (pathname.startsWith("/mobile/")) return true;
  if (pathname === "/api/v3/health") return true;
  if (pathname === "/api/v3/auth/login") return true;
  if (pathname === "/api/v3/auth/centers" || pathname.startsWith("/api/v3/auth/centers/")) return true;
  if (pathname === "/api/v3/dingtalk/callback") return true;
  if (/^\/api\/v3\/dingtalk\/[^/]+\/heartbeat$/.test(pathname)) return true;
  return false;
}

export function middleware(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && process.env.AUTH_MODE === "demo" && process.env.NEXT_PHASE !== "phase-production-build") {
    return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "生产环境已拒绝演示免登" } }, { status: 503 });
  }
  if (process.env.AUTH_MODE === "demo") {
    const { pathname } = request.nextUrl;
    if (isPublic(pathname)) return NextResponse.next();
    if (request.cookies.get("yz_user") || request.cookies.get("yz_session")) return NextResponse.next();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "未登录" } }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }
  const { pathname } = request.nextUrl;
  if (isPublic(pathname)) return NextResponse.next();
  if (request.cookies.get("yz_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: { code: "ERR-AUTH-003", message: "未登录" } }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  if (pathname !== "/") url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
