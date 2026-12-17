import { withEnv, env } from "cloudflare:workers";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorTypeOf, recordAudit } from "../../src/security/audit";
import type { TenantContext } from "../../src/tenant";
import { type Logs, auditRows, watchLogs } from "../helpers/logs";
import { callOnce } from "../helpers/mcp-client";
import { appClient } from "../helpers/pg";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, refusal } from "../helpers/shop";
import { PASSWORD, brokenHyperdrive } from "../helpers/worker-with";

// The audit log: one row and one log line for every tool call, with who, what and how it ended, and nothing of what was
// asked or answered.

let shop: Shop;
let staff: Caller;
let logs: Logs | undefined;

beforeEach(async () => {
  shop = await newShop();
  staff = await callerFor(shop.staff, callOnce);
});
afterEach(() => {
  logs?.restore();
  logs = undefined;
});
afterAll(closeCallers);

describe("the audit log", () => {
  it("has a row for each call: the person, the tool, how it ended, how long it took, and nothing else", async () => {
    data(await staff("show_stock", { search: "Basmati" }));
    refusal(await staff("record_stock_movements", { reason: "sold", lines: [{ product: "OIL", quantity: 1 }], note: "Sold to Mrs Rana" }));
    refusal(await staff("remove_member", { email: "kept-out-of-the-log@example.com" }));

    const rows = await auditRows(shop.orgId, shop.staff.identity.userId);
    expect(rows.map(({ tool, outcome }) => [tool, outcome])).toEqual([
      ["show_stock", "ok"],
      ["record_stock_movements", "error"],
      ["remove_member", "error"],
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(["at", "duration_ms", "entry_id", "org_id", "outcome", "request_id", "tool", "user_id"]);
      expect(row.request_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.duration_ms).toBeGreaterThanOrEqual(0);
    }
    expect(new Set(rows.map((row) => row.request_id)).size).toBe(3);
  });

  it("can't be changed or emptied by the server itself, which may only add to it", async () => {
    data(await staff("show_stock"));
    const app = await appClient();
    try {
      for (const statement of ["UPDATE public.audit_log SET outcome = 'ok'", "DELETE FROM public.audit_log", "TRUNCATE public.audit_log"]) {
        await app.query("BEGIN");
        await app.query("SELECT set_config('app.tenant_id', $1, true)", [shop.orgId]);
        await expect(app.query(statement), statement).rejects.toMatchObject({ code: "42501" });
        await app.query("ROLLBACK");
      }
    } finally {
      await app.end();
    }
  });

  it("never fails a call because the row couldn't be written, and the log line is there all the same", async () => {
    logs = watchLogs();
    const ctx: TenantContext = { ...shop.staff.identity, requestId: "req-no-database" };
    await withEnv({ ...env, HYPERDRIVE: brokenHyperdrive("closed port") }, () => recordAudit(ctx, "show_stock", "ok", 12));
    const events = logs.lines().map((line) => line.event);
    expect(events).toContain("tool.audit");
    expect(events).toContain("audit.write_failed");
    expect(logs.text()).not.toContain(PASSWORD);
  }, 30_000);
});

describe("the log line of a call", () => {
  it("says who, which tool, how it ended and what kind of failure it was, and holds no name, email, token or note", async () => {
    logs = watchLogs();
    const shown = await staff("get_supplier", { supplier: "1" });
    expect(shown.text).toContain("Karim Traders");
    refusal(await staff("remove_member", { email: "kept-out-of-the-log@example.com" }));

    const { orgId, userId } = shop.staff.identity;
    const lines = logs.lines().filter((line) => line.event === "tool.audit");
    expect(lines).toEqual([
      { org: orgId, request: expect.any(String), event: "tool.audit", user: userId, tool: "get_supplier", outcome: "ok", ms: expect.any(Number) },
      { org: orgId, request: expect.any(String), event: "tool.audit", user: userId, tool: "remove_member", outcome: "error", ms: expect.any(Number), errorType: "tool_error" },
    ]);
    for (const kept of ["Karim", "+92300", "Fridays", "kept-out-of-the-log", "Salman", shop.staff.token]) expect(logs.text()).not.toContain(kept);
  });

  it("names a thrown error by its class, never by its message", () => {
    class NeonTimeoutError extends Error {
      override name = "NeonTimeoutError";
    }
    expect(errorTypeOf("failed", new NeonTimeoutError("sara@example.com timed out"))).toBe("NeonTimeoutError");
    // A name that isn't a class name, or something that isn't an Error, is never copied.
    const odd = new Error("x");
    odd.name = "Error for sara@example.com";
    for (const thrown of [odd, "sara@example.com", undefined]) expect(errorTypeOf("failed", thrown)).toBe("Error");
  });

  it("gives every refusal a fixed word, and a call that worked or is waiting for the person none", () => {
    expect((["error", "rate_limited", "insufficient_scope"] as const).map((outcome) => errorTypeOf(outcome))).toEqual([
      "tool_error",
      "rate_limited",
      "insufficient_scope",
    ]);
    expect((["ok", "input_required"] as const).map((outcome) => errorTypeOf(outcome))).toEqual([undefined, undefined]);
  });
});
