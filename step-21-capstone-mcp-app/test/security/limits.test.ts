import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { type Limiters, TOO_MANY_CALLS, TOO_MANY_CHANGES, refuseOverLimits } from "../../src/security/limits";
import { MAX_CALLS_PER_MINUTE, MAX_CHANGES_PER_MINUTE } from "../../src/shared/call-limits";
import type { TenantContext } from "../../src/tenant";
import { type Logs, watchLogs } from "../helpers/logs";
import { callOnce, connectClient } from "../helpers/mcp-client";
import { newShop, refusal, rowsOf } from "../helpers/shop";
import { workerWith } from "../helpers/worker-with";

// The two limits before every tool: how many calls, and how many changes, a person may make in a minute.

const ctx: TenantContext = { orgId: "org-limits", userId: "user_limits", role: "staff", requestId: "req-limits", clientId: "test-client" };
const CALLS = "org:org-limits:user:user_limits:calls";
const CHANGES = "org:org-limits:user:user_limits:changes";

/** A stand-in for a limiter that allows everything, or nothing, and writes down what it was asked to count. */
function limiter(success: boolean, counted: string[] = []): RateLimit {
  return { limit: async ({ key }: { key: string }) => (counted.push(key), { success }) } as unknown as RateLimit;
}

let logs: Logs | undefined;
afterEach(() => {
  logs?.restore();
  logs = undefined;
});

describe("the limits", () => {
  it("count a person in their company: every call, and a change once more", async () => {
    const counted: string[] = [];
    const limiters: Limiters = { calls: limiter(true, counted), changes: limiter(true, counted) };
    expect(await refuseOverLimits(ctx, "show_stock", limiters)).toBeUndefined();
    expect(counted).toEqual([CALLS]);
    expect(await refuseOverLimits(ctx, "record_stock_movements", limiters)).toBeUndefined();
    expect(counted).toEqual([CALLS, CALLS, CHANGES]);
  });

  it("refuse the call past each limit, in words that say how many are allowed", async () => {
    const noCalls: Limiters = { calls: limiter(false), changes: limiter(true) };
    const noChanges: Limiters = { calls: limiter(true), changes: limiter(false) };
    expect(await refuseOverLimits(ctx, "show_stock", noCalls)).toEqual({ isError: true, content: [{ type: "text", text: TOO_MANY_CALLS }] });
    expect(await refuseOverLimits(ctx, "add_product", noChanges)).toEqual({ isError: true, content: [{ type: "text", text: TOO_MANY_CHANGES }] });
    // Somebody who may change nothing more for now can still look.
    expect(await refuseOverLimits(ctx, "show_stock", noChanges)).toBeUndefined();
    expect(TOO_MANY_CALLS).toContain(`${MAX_CALLS_PER_MINUTE} tool calls a minute`);
    expect(TOO_MANY_CHANGES).toContain(`${MAX_CHANGES_PER_MINUTE} changes a minute`);
  });

  it("refuse when a limiter can't be reached, and log it: a limit that is unsure must not let everything through", async () => {
    logs = watchLogs();
    const broken = { limit: () => Promise.reject(new TypeError("unreachable")) } as unknown as RateLimit;
    const refused = await refuseOverLimits(ctx, "show_stock", { calls: broken, changes: limiter(true) });
    expect(refused?.content[0]?.text).toBe("The call limit couldn't be checked just now, so show_stock didn't run. Try again in a few seconds.");
    expect(logs.lines()).toEqual([{ org: "org-limits", request: "req-limits", event: "limits.unreachable", tool: "show_stock", error: "TypeError" }]);
  });

  it("are bound to the Worker, each to a counter of its own", async () => {
    expect(await env.CALL_LIMIT.limit({ key: CALLS })).toEqual({ success: true });
    expect(await env.CHANGE_LIMIT.limit({ key: CHANGES })).toEqual({ success: true });
  });

  it("stop a tool before it does anything, and the audit log says so", async () => {
    const shop = await newShop();
    const client = await connectClient("modern", { token: shop.staff.token, send: workerWith({ CHANGE_LIMIT: limiter(false) }) });
    try {
      const before = await rowsOf(shop.orgId, "stock_movements");
      expect(refusal(await callOnce(client, "record_stock_movements", { reason: "sold", lines: [{ product: "RICE", quantity: 1 }] }))).toBe(TOO_MANY_CHANGES);
      expect(await rowsOf(shop.orgId, "stock_movements")).toBe(before);
      expect(await rowsOf(shop.orgId, "audit_log")).toBe(1);
    } finally {
      await client.close();
    }
  });
});
