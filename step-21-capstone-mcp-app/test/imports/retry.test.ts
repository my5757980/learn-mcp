import { describe, expect, it } from "vitest";
import { RETRY_DELAYS_SECONDS, mayPass, retryDelay } from "../../src/imports/retry";
import { DatabaseUnavailableError, OrderOutcomeUnknownError } from "../../src/sales/db";
import { TenantSetupError } from "../../src/tenancy/router";

// What a failed batch does next (research R10): which errors are tried again, and how long each try
// waits. Only a problem that may pass is worth another try.

/** An error as the pg driver throws one: a DatabaseError with Postgres's code. */
const postgresError = (code: string) => Object.assign(new Error("a database error"), { name: "DatabaseError", code });

describe("mayPass", () => {
  it("is true when the company's database didn't answer, before or after COMMIT", () => {
    for (const kind of ["connect", "timeout", "dropped"] as const) {
      expect(mayPass(new DatabaseUnavailableError("ref", kind)), kind).toBe(true);
      expect(mayPass(new OrderOutcomeUnknownError("ref", kind)), kind).toBe(true);
    }
  });

  it.each([
    ["40001", "serialization"],
    ["40P01", "deadlock"],
    ["55P03", "lock not available"],
    ["57014", "cancelled, a timeout"],
    ["53300", "too many connections"],
    ["08000", "connection exception"],
    ["08003", "connection does not exist"],
    ["08006", "connection failure"],
  ])("is true for Postgres's %s (%s)", (code) => {
    expect(mayPass(postgresError(code))).toBe(true);
  });

  it("is true when D1 or the tier lookup failed", () => {
    expect(mayPass(new Error("D1_ERROR: Network connection lost."))).toBe(true);
    // The tier is read from the shared database, so its failure is the database not answering.
    expect(mayPass(new DatabaseUnavailableError("ref", "connect"))).toBe(true);
  });

  it("is true for an error no one expected: the dead-letter queue ends it if it never passes", () => {
    expect(mayPass(new TypeError("Cannot read properties of undefined"))).toBe(true);
    expect(mayPass(postgresError("23505"))).toBe(true);
    expect(mayPass("a thrown string")).toBe(true);
    expect(mayPass(undefined)).toBe(true);
  });

  it("is false for a tier naming a database this Worker has no binding for, which fails the same way every time", () => {
    expect(mayPass(new TenantSetupError("ref"))).toBe(false);
  });
});

describe("retryDelay", () => {
  it("waits 30 seconds after the first try, 2 minutes after the second and 5 minutes after the third", () => {
    expect(RETRY_DELAYS_SECONDS).toEqual([30, 120, 300]);
    expect([1, 2, 3].map(retryDelay)).toEqual([30, 120, 300]);
  });

  it("keeps 5 minutes after any later try, and 30 seconds for a count below 1", () => {
    expect(retryDelay(4)).toBe(300);
    expect(retryDelay(10)).toBe(300);
    expect(retryDelay(0)).toBe(30);
  });
});
