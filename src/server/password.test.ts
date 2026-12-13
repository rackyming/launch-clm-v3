import { describe, expect, it } from "vitest";
import { DEMO_PASSWORD, hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("verifies scrypt hashes and rejects a wrong password", () => {
    const stored = hashPassword(DEMO_PASSWORD);
    expect(stored.salt).not.toBe(stored.hash);
    expect(verifyPassword(DEMO_PASSWORD, stored.salt, stored.hash)).toBe(true);
    expect(verifyPassword("wrong-password", stored.salt, stored.hash)).toBe(false);
    expect(verifyPassword(DEMO_PASSWORD, "", stored.hash)).toBe(false);
  });

  it("uses a fresh salt for each hash", () => {
    const a = hashPassword("Center#Test1");
    const b = hashPassword("Center#Test1");
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
});
