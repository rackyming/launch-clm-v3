import { cookies } from "next/headers";
import { parseUiMode, resolveUiMode, UI_MODE_COOKIE, type UiMode } from "@/domain/ui-mode";
import { prisma } from "./db";

export async function getUiMode(userId: string): Promise<UiMode> {
  const jar = await cookies();
  const cookie = parseUiMode(jar.get(UI_MODE_COOKIE)?.value);
  if (cookie) return cookie;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { uiMode: true } });
  return resolveUiMode({ stored: user?.uiMode });
}
