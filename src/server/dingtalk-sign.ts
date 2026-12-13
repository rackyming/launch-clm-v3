import { createHmac, timingSafeEqual } from "crypto";
import { cfg } from "./access";
import { audit } from "./audit";
import { prisma } from "./db";
import { ApiError } from "./http";

const WINDOW_MS = 300_000;
const NONCE_MS = 600_000;

export async function dingtalkSecret() {
  return process.env.DINGTALK_APP_SECRET || (await cfg("dingtalk.appSecret", "")) || (await cfg("dingtalk.appSecret.previous", ""));
}

export function signBody(secret: string, timestamp: string, nonce: string, rawBody: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${nonce}.${rawBody}`).digest("hex");
}

export function signCardToken(secret: string, cardId: string, userId: string, ttlMs = 30 * 60 * 1000) {
  const exp = Date.now() + ttlMs;
  const payload = `${cardId}.${userId}.${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifyCardToken(secret: string, token: string, cardId: string) {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [id, userId, expText, sig] = parts;
  if (id !== cardId) return null;
  const exp = Number(expText);
  if (!Number.isFinite(exp) || exp < Date.now()) return null;
  const expected = createHmac("sha256", secret).update(`${id}.${userId}.${expText}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function assertDingtalkCallback(input: {
  timestamp?: string;
  nonce?: string;
  signature?: string;
  token?: string;
  cardId: string;
  rawBody: string;
}) {
  const secret = await dingtalkSecret();
  if (!secret) {
    await deny("missing-secret");
  }
  if (input.token) {
    const userId = verifyCardToken(secret, input.token, input.cardId);
    if (!userId) await deny("bad-token");
    return { mode: "token" as const, userId };
  }
  const timestamp = input.timestamp || "";
  const nonce = input.nonce || "";
  const signature = input.signature || "";
  const ts = Number(timestamp);
  if (!timestamp || !nonce || !signature || !Number.isFinite(ts) || Math.abs(Date.now() - ts) > WINDOW_MS) {
    await deny("window");
  }
  const expected = signBody(secret, timestamp, nonce, input.rawBody);
  const previous = await cfg("dingtalk.appSecret.previous", "");
  const alt = previous ? signBody(previous, timestamp, nonce, input.rawBody) : "";
  if (!safeEqual(expected, signature) && !(alt && safeEqual(alt, signature))) await deny("signature");
  const nonceId = `dingtalk:nonce:${nonce}`;
  const seen = await prisma.idempotencyKey.findUnique({ where: { id: nonceId } });
  if (seen && Date.now() - seen.createdAt.getTime() < NONCE_MS) {
    throw new ApiError("ERR-VERSION-001", 409, "重复回调");
  }
  if (!seen) {
    await prisma.idempotencyKey.create({ data: { id: nonceId, path: "dingtalk-nonce", response: "1" } }).catch(async () => {
      throw new ApiError("ERR-VERSION-001", 409, "重复回调");
    });
  }
  await rateLimit(input.cardId);
  return { mode: "hmac" as const, userId: null };
}

async function rateLimit(cardId: string) {
  const since = new Date(Date.now() - 60_000);
  const recent = await prisma.idempotencyKey.count({ where: { path: `dingtalk:rate:${cardId}`, createdAt: { gte: since } } });
  if (recent >= 10) throw new ApiError("ERR-NOTIFY-002", 429);
  await prisma.idempotencyKey.create({ data: { id: `dingtalk:rate:${cardId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`, path: `dingtalk:rate:${cardId}`, response: "1" } });
}

async function deny(reason: string): Promise<never> {
  await audit("anonymous", "DINGTALK_CALLBACK_DENIED", "dingtalk", "callback", reason, { result: "BLOCKED", category: "DENIED" });
  throw new ApiError("ERR-AUTH-003", 401, "越权访问");
}

export async function assertCardToken(cardId: string, token?: string) {
  const secret = await dingtalkSecret();
  if (!secret || !token || !verifyCardToken(secret, token, cardId)) {
    await audit("anonymous", "DINGTALK_CALLBACK_DENIED", "dingtalk", cardId, "heartbeat", { result: "BLOCKED", category: "DENIED" });
    throw new ApiError("ERR-AUTH-003", 401, "越权访问");
  }
}
