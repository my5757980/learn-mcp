import { describe, expect, it } from "vitest";
import { ID_PATTERN, type Identity, identityFrom, isSafeId } from "../src/tenant";

// The caller's identity, as the /mcp guard verified it, and the one pattern every company and user
// ID must match. From step 05 the company ID is also the org_id of each sales row, and the
// database's CHECK on org_id uses the same pattern (data-model.md).

const rep: Identity = { userId: "user_A1", orgId: "org-1", role: "member", clientId: "client-1" };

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

describe("identityFrom", () => {
  it("reads the identity the /mcp guard put in authInfo", () => {
    expect(identityFrom({ extra: { identity: rep } })).toEqual(rep);
  });

  it("throws when a request carries no identity, so no tool can run unscoped", () => {
    expect(() => identityFrom(undefined)).toThrow();
    expect(() => identityFrom({})).toThrow();
    expect(() => identityFrom({ extra: {} })).toThrow();
  });

  it("throws for a malformed identity, including a role other than member or admin", () => {
    for (const identity of [
      { ...rep, role: "owner" },
      { ...rep, userId: "a:b" },
      { ...rep, orgId: "" },
      { ...rep, clientId: 42 },
      "not an object",
    ]) {
      expect(() => identityFrom({ extra: { identity } })).toThrow();
    }
  });
});
