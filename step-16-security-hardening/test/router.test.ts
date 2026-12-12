import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { DatabaseUnavailableError, sql } from "../src/sales/db";
import { TenantSetupError, withTenant } from "../src/tenancy/router";
import type { TenantContext } from "../src/tenant";

// The router, called directly in the Workers runtime (FR-014 to FR-016, FR-020; research R5): each
// context reaches its own database with its company set, and one database being down affects only
// the companies that live in it.

const REQUEST = "9b8a7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const base = { userId: "user-router", role: "member", requestId: REQUEST, clientId: "test-client" } as const;
const shared: TenantContext = { ...base, orgId: "fixture-a", tier: { kind: "shared" } };
const dedicated: TenantContext = {
  ...base,
  orgId: "saffron-retail",
  tier: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" },
};

/** Which database the call reached, and the company it was set to. $1 is the company. */
const WHERE_AM_I = sql`
  SELECT current_database() AS database, current_setting('app.tenant_id', true) AS company
  WHERE $1::text IS NOT NULL`;

let logged: MockInstance<typeof console.error>;
beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => logged.mockRestore());

/** The JSON log lines written so far. */
const logLines = () => logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);

/** env with the binding `name` pointed at a closed port on the test server. */
function withClosedPort(name: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON"): Env {
  const url = new URL(env[name].connectionString);
  url.port = "1";
  return { ...env, [name]: { connectionString: url.toString() } as Hyperdrive };
}

describe("withTenant", () => {
  it("sends a shared company to the shared database, with its company set", async () => {
    expect(await withTenant(shared, env, "read", ({ query }) => query(WHERE_AM_I))).toEqual([
      { database: "stockroom_test", company: "fixture-a" },
    ]);
  });

  it("sends the dedicated company to its own database, with its company set there too", async () => {
    expect(await withTenant(dedicated, env, "read", ({ query }) => query(WHERE_AM_I))).toEqual([
      { database: "stockroom_test_saffron", company: "saffron-retail" },
    ]);
  });

  it("keeps a shared company working while the dedicated database is down", async () => {
    const saffronDown = withClosedPort("HYPERDRIVE_SAFFRON");
    const error = await withTenant(dedicated, saffronDown, "read", ({ query }) => query(WHERE_AM_I)).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    expect(await withTenant(shared, saffronDown, "read", ({ query }) => query(WHERE_AM_I))).toEqual([
      { database: "stockroom_test", company: "fixture-a" },
    ]);
  }, 30_000);

  it("keeps the dedicated company working while the shared database is down", async () => {
    const sharedDown = withClosedPort("HYPERDRIVE");
    expect(await withTenant(dedicated, sharedDown, "read", ({ query }) => query(WHERE_AM_I))).toEqual([
      { database: "stockroom_test_saffron", company: "saffron-retail" },
    ]);
  }, 30_000);

  it("refuses a binding name the router doesn't know, logs it with the company, and never uses the shared database", async () => {
    const unknown: TenantContext = { ...shared, orgId: "unknown-binding", tier: { kind: "dedicated", binding: "HYPERDRIVE_UNKNOWN" } };
    let ran = false;
    const error = await withTenant(unknown, env, "read", async () => {
      ran = true;
    }).catch((caught: unknown) => caught);
    expect(ran).toBe(false);
    expect(error).toBeInstanceOf(TenantSetupError);
    const { message, reference } = error as TenantSetupError;
    expect(message).toBe(`This company's data isn't set up correctly. Contact Stockroom support. (ref ${reference})`);
    const line = logLines().find((entry) => entry.ref === reference);
    expect(line).toEqual({
      org: "unknown-binding",
      request: REQUEST,
      event: "tenant_setup_error",
      ref: reference,
      binding: "HYPERDRIVE_UNKNOWN",
    });
  });

  it("refuses every call when the tier is unknown, with the failed lookup's reference", async () => {
    const reference = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    let ran = false;
    const error = await withTenant({ ...shared, tier: { kind: "unknown", reference } }, env, "read", async () => {
      ran = true;
    }).catch((caught: unknown) => caught);
    expect(ran).toBe(false);
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    expect((error as DatabaseUnavailableError).reference).toBe(reference);
  });
});
