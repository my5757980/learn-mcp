import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TIER_CACHE_SECONDS, resolveTier } from "../src/tenancy/tier";
import { tenantKey } from "../src/tenant";
import { uniqueOrgId } from "./helpers/pg";
import { DEDICATED_ORG, SHARED_ORG } from "./helpers/tenancy";

// Where a company's rows live (FR-002, FR-013; research R3): the tenants table in the shared
// database, cached in KV for 5 minutes. A company with no row is shared. KV is fresh for every test
// file, but shared by the tests in this one, so each test that needs an empty cache uses a new
// company.

const REQUEST = "5d1f0a6e-2c3b-4d5e-9f60-718293a4b5c6";
const scope = (orgId: string) => ({ orgId, requestId: REQUEST });

describe("resolveTier", () => {
  it("says shared for a company with no tenants row", async () => {
    expect(await resolveTier(env, scope(SHARED_ORG))).toEqual({ kind: "shared" });
  });

  it("says dedicated, with its binding, for saffron-retail", async () => {
    expect(await resolveTier(env, scope(DEDICATED_ORG))).toEqual({ kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" });
    expect(await env.CACHE.get(tenantKey({ orgId: DEDICATED_ORG }, "tier"), "json")).toEqual({
      tier: "dedicated",
      binding: "HYPERDRIVE_SAFFRON",
    });
  });

  it("caches the answer under org:<orgId>:tier, for 300 seconds", async () => {
    const orgId = uniqueOrgId("tier");
    const before = Math.floor(Date.now() / 1000);
    expect(await resolveTier(env, scope(orgId))).toEqual({ kind: "shared" });
    const after = Math.ceil(Date.now() / 1000);

    const key = tenantKey({ orgId }, "tier");
    expect(key).toBe(`org:${orgId}:tier`);
    expect(await env.CACHE.get(key, "json")).toEqual({ tier: "shared" });
    expect(TIER_CACHE_SECONDS).toBe(300);
    const { keys } = await env.CACHE.list({ prefix: key });
    expect(keys).toHaveLength(1);
    expect(keys[0].expiration).toBeGreaterThanOrEqual(before + 300);
    expect(keys[0].expiration).toBeLessThanOrEqual(after + 300);
  });

  it("returns a cached answer without reading the database", async () => {
    // The database has no row for this company, so it would say shared. Only the cache says this.
    const orgId = uniqueOrgId("tier");
    await env.CACHE.put(tenantKey({ orgId }, "tier"), JSON.stringify({ tier: "dedicated", binding: "HYPERDRIVE_MARKER" }), {
      expirationTtl: 300,
    });
    expect(await resolveTier(env, scope(orgId))).toEqual({ kind: "dedicated", binding: "HYPERDRIVE_MARKER" });
  });

  it("ignores a malformed cached value, and puts the database's answer in its place", async () => {
    for (const bad of [
      "not json",
      JSON.stringify({ tier: "premium" }),
      JSON.stringify({ tier: "dedicated" }),
      JSON.stringify({ tier: "dedicated", binding: "DB" }),
      JSON.stringify({ tier: "shared", binding: "HYPERDRIVE_SAFFRON" }),
    ]) {
      const orgId = uniqueOrgId("tier");
      const key = tenantKey({ orgId }, "tier");
      await env.CACHE.put(key, bad, { expirationTtl: 300 });
      expect(await resolveTier(env, scope(orgId)), bad).toEqual({ kind: "shared" });
      expect(await env.CACHE.get(key, "json"), bad).toEqual({ tier: "shared" });
    }
  });

  it("refuses an unsafe company before any lookup", async () => {
    await expect(resolveTier(env, scope("a:b"))).rejects.toThrow();
  });
});
