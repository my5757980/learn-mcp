import { tracing } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type EventsProducer, publishEvents } from "../../src/events/publish";
import { inSpan } from "../../src/observability/spans";
import { errorTypeOf, recordAudit } from "../../src/security/audit";
import type { TenantContext } from "../../src/tenant";
import { watchLogs } from "../helpers/events";
import { callOnce, connectClient } from "../helpers/mcp-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";
import { newestOrderCustomer, renameCustomer } from "../security/db";

// Step 17 (specs/step-17-testing-and-observability/spec.md US4; FR-006 and FR-007): the errorType in
// each tool.audit line, and the custom spans of src/observability/spans.ts. Locally no trace is
// exported, so the span tests stand in for tracing.enterSpan and record what the server writes.

/** One span as the server wrote it. */
interface SeenSpan {
  name: string;
  attributes: Record<string, unknown>;
  status?: unknown;
}

/** Records every span the server enters from now on, in place of the runtime's tracing. */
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
  vi.spyOn(tracing, "enterSpan").mockImplementation(enter as unknown as typeof tracing.enterSpan);
  return seen;
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** Collects everything written to the console from now on, JSON or not, and keeps it off the screen. */
function captureConsole() {
  const written: string[] = [];
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      written.push(args.map((arg) => (typeof arg === "string" ? arg : (JSON.stringify(arg) ?? String(arg)))).join(" "));
    }),
  );
  return {
    text: () => written.join("\n"),
    /** The lines that are JSON objects, as the Worker writes its log lines. */
    jsonLines: () =>
      written.flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as unknown;
          return typeof parsed === "object" && parsed !== null ? [parsed as Record<string, unknown>] : [];
        } catch {
          return [];
        }
      }),
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

/** A thrown error whose message holds data, as a driver's might. */
class NeonTimeoutError extends Error {
  override name = "NeonTimeoutError";
}

describe("errorType in the tool.audit line (FR-006)", () => {
  it("gives a category for each refusal, the class for a thrown error, and nothing for a call that worked", () => {
    expect(errorTypeOf("ok")).toBeUndefined();
    expect(errorTypeOf("input_required")).toBeUndefined();
    expect(errorTypeOf("error")).toBe("tool_error");
    expect(errorTypeOf("rate_limited")).toBe("rate_limited");
    expect(errorTypeOf("insufficient_scope")).toBe("insufficient_scope");
    expect(errorTypeOf("failed", new NeonTimeoutError("customer@private.test timed out"))).toBe("NeonTimeoutError");
    // A name that isn't a class name, or something that isn't an Error, is never copied into the log.
    const odd = new Error("x");
    odd.name = "Error for customer@private.test";
    expect(errorTypeOf("failed", odd)).toBe("Error");
    expect(errorTypeOf("failed", "customer@private.test")).toBe("Error");
    expect(errorTypeOf("failed")).toBe("Error");
  });

  it("is in a member's audit lines, and no log line holds an email, a name, a token or an argument value", async () => {
    const company = await newSharedCompany();
    const rep = await personIn(company.orgId, "member");
    const customerName = `Customer ${crypto.randomUUID()}`;
    await renameCustomer(company.orgId, await newestOrderCustomer(company.orgId), customerName);
    const client = await connectClient("modern", { token: rep.token });
    const email = "kept-out-of-the-log@stockroom.test";
    const output = captureConsole();
    try {
      const orders = await callOnce(client, "list_orders", {});
      expect(orders.isError).toBe(false);
      // The answer holds the customer's name; the log lines must not.
      expect(orders.text).toContain(customerName);
      expect((await callOnce(client, "remove_member", { email })).isError).toBe(true);
      const ctx = { orgId: company.orgId, userId: rep.identity.userId, requestId: "req-failed", role: "member", tier: { kind: "shared" } } as TenantContext;
      await recordAudit(ctx, "list_orders", "failed", 3, { error: new NeonTimeoutError(`${email} could not be reached`) });
    } finally {
      output.restore();
    }

    for (const kept of [email, customerName, rep.token]) expect(output.text()).not.toContain(kept);
    const lines = output.jsonLines().filter((line) => line.event === "tool.audit");
    expect(lines.map(({ tool, outcome, errorType }) => ({ tool, outcome, errorType }))).toEqual([
      { tool: "list_orders", outcome: "ok", errorType: undefined },
      { tool: "remove_member", outcome: "error", errorType: "tool_error" },
      { tool: "list_orders", outcome: "failed", errorType: "NeonTimeoutError" },
    ]);
    expect("errorType" in lines[0]!).toBe(false);
  });
});

describe("custom spans (FR-007)", () => {
  it("runs the work in the runtime's own tracing and gives back its answer", async () => {
    expect(await inSpan("queue.send", { queue: "events", messages: 1 }, async () => 42)).toBe(42);
  });

  it("marks a failed span with the error's class, never its message, and throws the same error on", async () => {
    const seen = recordSpans();
    const error = new TypeError("the order for customer@private.test failed");
    await expect(
      inSpan("workflow.create", { workflow: "sales-report" }, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(seen).toEqual([
      { name: "workflow.create", attributes: { workflow: "sales-report", "error.type": "TypeError" }, status: { code: "error" } },
    ]);
    expect(JSON.stringify(seen)).not.toContain("customer@private.test");
  });

  it("puts each Neon transaction of a tool call in neon.transaction, with the company, tier, mode and request only", async () => {
    const company = await newSharedCompany();
    const rep = await personIn(company.orgId, "member");
    const client = await connectClient("modern", { token: rep.token });
    const seen = recordSpans();
    expect((await callOnce(client, "list_orders", {})).isError).toBe(false);

    const transactions = seen.filter((span) => span.name === "neon.transaction");
    // The orders are read, then the audit row is written.
    expect(transactions.map((span) => span.attributes["db.mode"])).toEqual(expect.arrayContaining(["read", "write"]));
    for (const span of transactions) {
      expect(Object.keys(span.attributes).sort()).toEqual(["db.mode", "request.id", "tenant.org", "tenant.tier"]);
      expect(span.attributes["tenant.org"]).toBe(company.orgId);
      expect(span.attributes["tenant.tier"]).toBe("shared");
      expect(String(span.attributes["request.id"]).length).toBeGreaterThan(0);
      expect(span.status).toBeUndefined();
    }
  });

  it("puts each send to the events queue in queue.send, with the queue and how many messages", async () => {
    const seen = recordSpans();
    const sent: unknown[] = [];
    // Only the sent messages matter here, not the queue's answer, so the stand-in gives back none.
    const producer = {
      sendBatch: async (messages: Iterable<unknown>) => {
        sent.push(...messages);
      },
    } as unknown as EventsProducer;
    const logs = watchLogs();
    try {
      await publishEvents(producer, { orgId: "org_spans", userId: "user_spans", requestId: "req-spans" }, [crypto.randomUUID(), crypto.randomUUID()]);
    } finally {
      logs.restore();
    }
    expect(sent).toHaveLength(2);
    expect(seen).toEqual([{ name: "queue.send", attributes: { queue: "events", messages: 2, "request.id": "req-spans" } }]);
  });
});
