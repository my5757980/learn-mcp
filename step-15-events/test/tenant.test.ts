import { describe, expect, it } from "vitest";
import {
  ID_PATTERN,
  type TenantContext,
  contextFrom,
  envelopeFor,
  isRole,
  isSafeId,
  tenantKey,
  tenantObjectName,
} from "../src/tenant";

// The tenant context the /mcp guard builds once per request, the one pattern every company and
// user ID must match, and the helpers that put the company first in every name (FR-009 to FR-012,
// FR-040, SC-007). From step 05 the company ID is also the org_id of each sales row, and the
// database's CHECK on org_id uses the same pattern (data-model.md).

const ctx: TenantContext = {
  orgId: "fixture-a",
  userId: "user_A1",
  role: "member",
  tier: { kind: "shared" },
  requestId: "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f",
  clientId: "client-1",
};
const dedicated: TenantContext = {
  ...ctx,
  orgId: "saffron-retail",
  role: "admin",
  tier: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" },
};
const unknownTier: TenantContext = { ...ctx, tier: { kind: "unknown", reference: "0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9" } };

describe("safe IDs", () => {
  it("refuse anything outside the pattern", () => {
    for (const bad of ["", "a".repeat(65), "org:2", "a b", "a/b", "ü", "x'; DROP TABLE orders; --"]) {
      expect(isSafeId(bad)).toBe(false);
    }
  });

  it("accept the ID forms the sign-in service makes, and the demo company's", () => {
    for (const good of ["a", "a".repeat(64), "nb4dFq8GxYz1KpL0aBcDeFgHiJkLmNoP", "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f", "stockroom-demo"]) {
      expect(isSafeId(good)).toBe(true);
    }
    expect(ID_PATTERN.source).toBe("^[A-Za-z0-9_-]{1,64}$");
  });
});

describe("isRole", () => {
  it("accepts member and admin, and nothing else", () => {
    expect(isRole("member")).toBe(true);
    expect(isRole("admin")).toBe(true);
    for (const bad of ["owner", "Admin", "", null, undefined, 1]) expect(isRole(bad)).toBe(false);
  });
});

describe("contextFrom", () => {
  it("reads the context the /mcp guard put in authInfo, for each kind of tier", () => {
    expect(contextFrom({ extra: { context: ctx } })).toEqual(ctx);
    expect(contextFrom({ extra: { context: dedicated } })).toEqual(dedicated);
    expect(contextFrom({ extra: { context: unknownTier } })).toEqual(unknownTier);
  });

  it("keeps only the context's own fields", () => {
    expect(contextFrom({ extra: { context: { ...ctx, sneaky: "fixture-b" } } })).toStrictEqual(ctx);
  });

  it("throws when a request carries no context, so no tool can run unscoped", () => {
    expect(() => contextFrom(undefined)).toThrow();
    expect(() => contextFrom({})).toThrow();
    expect(() => contextFrom({ extra: {} })).toThrow();
    // Step 06's identity alone is not enough: it has no tier and no request ID.
    const { userId, orgId, role, clientId } = ctx;
    expect(() => contextFrom({ extra: { identity: { userId, orgId, role, clientId } } })).toThrow();
  });

  it("throws for a malformed context", () => {
    for (const context of [
      { ...ctx, role: "owner" },
      { ...ctx, userId: "a:b" },
      { ...ctx, orgId: "" },
      { ...ctx, clientId: 42 },
      { ...ctx, requestId: "" },
      { ...ctx, requestId: "a b" },
      { ...ctx, tier: undefined },
      { ...ctx, tier: "shared" },
      { ...ctx, tier: { kind: "premium" } },
      { ...ctx, tier: { kind: "dedicated" } },
      { ...ctx, tier: { kind: "dedicated", binding: "DB" } },
      { ...ctx, tier: { kind: "dedicated", binding: "HYPERDRIVE_saffron" } },
      { ...ctx, tier: { kind: "unknown" } },
      { ...ctx, tier: { kind: "unknown", reference: "a b" } },
      "not an object",
    ]) {
      expect(() => contextFrom({ extra: { context } }), JSON.stringify(context)).toThrow();
    }
  });
});

describe("tenantKey", () => {
  it("starts every key with the company", () => {
    expect(tenantKey({ orgId: "fixture-a" }, "settings")).toBe("org:fixture-a:settings");
    expect(tenantKey(ctx, "tier")).toBe("org:fixture-a:tier");
  });

  it("joins several parts with colons", () => {
    expect(tenantKey(ctx, "report", "2026-12")).toBe("org:fixture-a:report:2026-12");
  });

  it("gives another company another key for the same parts", () => {
    expect(tenantKey({ orgId: "fixture-b" }, "settings")).not.toBe(tenantKey({ orgId: "fixture-a" }, "settings"));
  });

  it("throws for no parts, an unsafe part, or an unsafe company", () => {
    expect(() => tenantKey(ctx)).toThrow();
    for (const part of ["", "a:b", "a/b", "a b", "x".repeat(65)]) expect(() => tenantKey(ctx, part), part).toThrow();
    for (const orgId of ["", "a:b", "org/1", "x".repeat(65)]) expect(() => tenantKey({ orgId }, "settings"), orgId).toThrow();
  });
});

describe("tenantObjectName", () => {
  it("names a person's object by company and person", () => {
    expect(tenantObjectName(ctx)).toBe("org:fixture-a:user:user_A1");
  });

  it("names a company-wide object by the company alone", () => {
    expect(tenantObjectName(ctx, "company")).toBe("org:fixture-a");
  });

  it("never gives two people, or two companies, the same name", () => {
    const names = new Set([
      tenantObjectName(ctx),
      tenantObjectName({ ...ctx, userId: "user_B2" }),
      tenantObjectName({ ...ctx, orgId: "fixture-b" }),
      tenantObjectName(ctx, "company"),
      tenantObjectName({ ...ctx, orgId: "fixture-b" }, "company"),
    ]);
    expect(names.size).toBe(5);
  });

  it("throws for an unsafe company or person", () => {
    expect(() => tenantObjectName({ ...ctx, orgId: "a:b" })).toThrow();
    expect(() => tenantObjectName({ ...ctx, userId: "" })).toThrow();
    expect(() => tenantObjectName({ ...ctx, orgId: "a/b" }, "company")).toThrow();
  });
});

describe("envelopeFor", () => {
  it("is exactly the company, the person and the request, from the context", () => {
    expect(envelopeFor(dedicated)).toStrictEqual({
      orgId: "saffron-retail",
      userId: "user_A1",
      requestId: "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f",
    });
    expect(Object.keys(envelopeFor(ctx)).sort()).toEqual(["orgId", "requestId", "userId"]);
  });
});
