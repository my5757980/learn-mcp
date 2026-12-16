import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { companyUsage } from "../../src/billing/usage-client";
import { currentMonth } from "../../src/reports/period";
import { uniqueOrgId } from "../helpers/pg";

// Step 20: each company's counter, a Durable Object (src/billing/usage.ts;
// specs/step-20-billing-and-distribution/spec.md, FR-004 and FR-005). Every test uses a new company, so
// each starts with nothing used. test/billing/gate.test.ts checks the same limit through real tool calls.

const usageOf = (orgId: string) => companyUsage({ orgId, userId: "anyone" });
const newUsage = () => usageOf(uniqueOrgId("usage"));
const thisMonth = () => currentMonth(new Date());

describe("a company's counter", () => {
  it("takes a call's credits while the limit leaves room for all of them, and nothing otherwise", async () => {
    const usage = newUsage();
    expect(await usage.spend(60, 100)).toEqual({ allowed: true, period: thisMonth(), used: 60 });
    expect(await usage.spend(41, 100)).toEqual({ allowed: false, period: thisMonth(), used: 60 });
    expect(await usage.spend(40, 100)).toEqual({ allowed: true, period: thisMonth(), used: 100 });
    expect(await usage.spend(1, 100)).toEqual({ allowed: false, period: thisMonth(), used: 100 });
    expect(await usage.read()).toEqual({ period: thisMonth(), used: 100 });
  });

  it("never passes the limit when twenty calls arrive at the same moment: it takes them one at a time", async () => {
    const usage = newUsage();
    const spent = await Promise.all(Array.from({ length: 20 }, () => usage.spend(3, 30)));
    const allowed = spent.filter((one) => one.allowed);
    expect(allowed).toHaveLength(10);
    // Each saw the one before it: 3, 6, 9 and so on, and no total twice.
    expect(allowed.map((one) => one.used).sort((a, b) => a - b)).toEqual(Array.from({ length: 10 }, (_, i) => (i + 1) * 3));
    expect((await usage.read()).used).toBe(30);
  });

  it("uses the limit that comes with the call, so an upgrade counts at once", async () => {
    const usage = newUsage();
    await usage.spend(100, 100);
    expect((await usage.spend(1, 100)).allowed).toBe(false);
    expect(await usage.spend(1, 5000)).toMatchObject({ allowed: true, used: 101 });
    // And so does a smaller plan: what was used stays used.
    expect(await usage.spend(1, 100)).toMatchObject({ allowed: false, used: 101 });
  });

  it("starts from nothing in a new month", async () => {
    const usage = newUsage();
    await runInDurableObject(usage, (_object, state) => state.storage.kv.put("used", { period: "2026-01", used: 100 }));
    expect(await usage.read()).toEqual({ period: thisMonth(), used: 0 });
    expect(await usage.spend(5, 100)).toMatchObject({ allowed: true, period: thisMonth(), used: 5 });
  });

  it("gives back what a call took, never more than was used, and nothing into another month", async () => {
    const usage = newUsage();
    await usage.spend(24, 100);
    await usage.giveBack(24, thisMonth());
    expect((await usage.read()).used).toBe(0);
    await usage.giveBack(5, thisMonth());
    expect((await usage.read()).used).toBe(0);

    await usage.spend(10, 100);
    // A call that began just before midnight on the month's last day.
    await usage.giveBack(10, "2026-01");
    expect((await usage.read()).used).toBe(10);
    await usage.giveBack(24, thisMonth());
    expect((await usage.read()).used).toBe(0);
  });

  it("refuses a cost that isn't a whole number from 0, so a bug can't lower the count", async () => {
    await runInDurableObject(newUsage(), (usage) => {
      for (const credits of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() => usage.spend(credits, 100), String(credits)).toThrow(RangeError);
        expect(() => usage.giveBack(credits, thisMonth()), String(credits)).toThrow(RangeError);
      }
      expect(usage.read().used).toBe(0);
    });
  });

  it("is the company's own: one object, named from its ID, for all its people", async () => {
    const orgId = uniqueOrgId("usage");
    await companyUsage({ orgId, userId: "person_one" }).spend(7, 100);
    expect((await companyUsage({ orgId, userId: "person_two" }).read()).used).toBe(7);
    expect((await env.COMPANY_USAGE.getByName(`org:${orgId}`).read()).used).toBe(7);
    expect((await newUsage().read()).used).toBe(0);
  });
});
