import { describe, expect, it } from "vitest";
import { PBKDF2_ITERATIONS, hashPassword, verifyPassword } from "../src/auth/password";

// Passwords are stored with Web Crypto PBKDF2, because the sign-in library's default needs more CPU
// than the free plan allows (specs/step-04-auth/research.md, R10; contracts §8).

/** Decodes standard base64 into bytes. */
function bytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

describe("password storage", () => {
  it("stores pbkdf2_sha256$<iterations>$<salt>$<key> with a 16-byte salt and a 32-byte key", async () => {
    const stored = await hashPassword("correct horse battery");
    const [scheme, iterations, salt, key, ...rest] = stored.split("$");
    expect(scheme).toBe("pbkdf2_sha256");
    expect(Number(iterations)).toBe(PBKDF2_ITERATIONS);
    expect(bytes(salt!)).toHaveLength(16);
    expect(bytes(key!)).toHaveLength(32);
    expect(rest).toEqual([]);
  });

  it("salts every hash, so two people with one password get different values", async () => {
    expect(await hashPassword("same password")).not.toBe(await hashPassword("same password"));
  });

  it("verifies the right password and refuses a wrong one", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(await verifyPassword({ hash: stored, password: "correct horse battery" })).toBe(true);
    expect(await verifyPassword({ hash: stored, password: "correct horse batterY" })).toBe(false);
    expect(await verifyPassword({ hash: stored, password: "" })).toBe(false);
  });

  it("refuses any stored value that is not in the format", async () => {
    const good = await hashPassword("pw");
    const [, , salt, key] = good.split("$");
    for (const bad of [
      "",
      "plain text",
      `scrypt$${PBKDF2_ITERATIONS}$${salt}$${key}`,
      `pbkdf2_sha256$many$${salt}$${key}`,
      `pbkdf2_sha256$0$${salt}$${key}`,
      `pbkdf2_sha256$${PBKDF2_ITERATIONS}$!!!$${key}`,
      `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}`,
      `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${key}$extra`,
    ]) {
      expect(await verifyPassword({ hash: bad, password: "pw" })).toBe(false);
    }
  });

  it("still verifies a hash made with another iteration count, so the count can change later", async () => {
    const older = await hashPassword("pw", 1_000);
    expect(older.startsWith("pbkdf2_sha256$1000$")).toBe(true);
    expect(await verifyPassword({ hash: older, password: "pw" })).toBe(true);
  });

  it("runs at 100,000 iterations in workerd", async () => {
    // Research R10, as found on 2026-12-04: workerd has a check that refuses PBKDF2 counts above a
    // limit ("Pbkdf2 failed: iteration counts above ..."), but it doesn't fire in local runs, where
    // 100,001 is accepted. So new hashes use exactly 100,000, and the first live sign-in after the
    // deploy confirms that count works on Cloudflare (tasks.md, T053).
    await expect(hashPassword("pw", 100_000)).resolves.toMatch(/^pbkdf2_sha256\$100000\$/);
  });
});
