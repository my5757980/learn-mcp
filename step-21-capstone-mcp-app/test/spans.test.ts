import { tracing } from "cloudflare:workers";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { inSpan } from "../src/observability/spans";
import { callerFor, closeCallers, data, newShop } from "./helpers/shop";

// The spans in src/observability/spans.ts. No trace is exported here, so these tests stand in for the runtime's
// tracing and keep what the server writes.

/** One span as the server wrote it. */
interface SeenSpan {
  name: string;
  attributes: Record<string, unknown>;
  status?: unknown;
}

/** Records every span from now on, in place of the runtime's tracing. */
function recordSpans(): SeenSpan[] {
  const seen: SeenSpan[] = [];
  const enter = (name: string, callback: (span: unknown) => unknown) => {
    const record: SeenSpan = { name, attributes: {} };
    seen.push(record);
    const span = {
      setAttributes: (values: Record<string, unknown>) => (Object.assign(record.attributes, values), span),
      setAttribute: (key: string, value: unknown) => ((record.attributes[key] = value), span),
      setStatus: (status: unknown) => ((record.status = status), span),
    };
    return callback(span);
  };
  // The real function is generic, and the server uses only these three methods of a span.
  vi.spyOn(tracing, "enterSpan").mockImplementation(enter as unknown as typeof tracing.enterSpan);
  return seen;
}

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(closeCallers);

describe("custom spans", () => {
  it("run the work in the runtime's own tracing and give back its answer", async () => {
    expect(await inSpan("queue.send", { messages: 1 }, async () => 42)).toBe(42);
  });

  it("name the error's class, never its message, and throw the same error on", async () => {
    const seen = recordSpans();
    const error = new TypeError("the order for Karim Traders failed");
    await expect(
      inSpan("queue.send", { messages: 1 }, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(seen).toEqual([{ name: "queue.send", attributes: { messages: 1, "error.type": "TypeError" }, status: { code: "error" } }]);
  });

  it("are written for each transaction of a tool call, with the company, the mode and the request, and no data", async () => {
    const shop = await newShop();
    const staff = await callerFor(shop.staff);
    const seen = recordSpans();
    data(await staff("show_stock", { search: "rice" }));

    const transactions = seen.filter((span) => span.name === "neon.transaction");
    // The stock is read, and then the audit row is written.
    expect(transactions.map((span) => span.attributes["db.mode"])).toEqual(["read", "write"]);
    for (const span of transactions) {
      expect(span).toEqual({
        name: "neon.transaction",
        attributes: { "tenant.org": shop.orgId, "db.mode": expect.any(String), "request.id": expect.stringMatching(/^[0-9a-f-]{36}$/) },
      });
    }
    // Both belong to the same request.
    expect(new Set(transactions.map((span) => span.attributes["request.id"])).size).toBe(1);
  });
});
