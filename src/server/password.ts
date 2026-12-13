import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEYLEN = 64;
const SCRYPT = { N: 16384, r: 8, p: 1 } as const;

export const DEMO_PASSWORD = "Demo#Center2026";
export const MAX_LOGIN_FAILURES = 5;
export const LOCK_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, KEYLEN, SCRYPT).toString("hex");
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHex: string) {
  if (!salt || !expectedHex || !password) return false;
  const actual = scryptSync(password, salt, KEYLEN, SCRYPT);
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(actual, expected);
}

export const DUMMY_SALT = "11".repeat(16);
export const DUMMY_HASH = hashPassword("dummy-password-not-used", DUMMY_SALT).hash;
