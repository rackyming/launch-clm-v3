import { cookies } from "next/headers";
import { parseUiMode, parseZoom, resolveUiMode, resolveZoom, UI_MODE_COOKIE, ZOOM_COOKIE, type UiMode, type ZoomLevel } from "@/domain/ui-mode";
import { prisma } from "./db";
import { ApiError } from "./http";

export async function getUiMode(userId: string): Promise<UiMode> {
  const jar = await cookies();
  const cookie = parseUiMode(jar.get(UI_MODE_COOKIE)?.value);
  if (cookie) return cookie;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { uiMode: true } });
  return resolveUiMode({ stored: user?.uiMode });
}

export async function getZoom(userId: string, query?: string | null): Promise<ZoomLevel> {
  const jar = await cookies();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { zoom: true } });
  return resolveZoom({ query, cookie: jar.get(ZOOM_COOKIE)?.value, stored: user?.zoom });
}

export async function saveZoom(userId: string, zoom: string) {
  const parsed = parseZoom(zoom);
  if (!parsed) throw new ApiError("ERR-AUTH-003", 400, "缩放仅支持总览或明细");
  await prisma.user.update({ where: { id: userId }, data: { zoom: parsed } });
  return { zoom: parsed };
}
