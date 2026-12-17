import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DatabaseUnavailableError, OutcomeUnknownError, type TransactionClient, runInTenantTransaction, sql, withTenant } from "../src/tenancy/db";
import { failedCallResult } from "../src/tools/results";
import { type Logs, watchLogs } from "./helpers/logs";
import { type ToolCall, callOnce, connectClient } from "./helpers/mcp-client";
import { appClient, uniqueId } from "./helpers/pg";
import { type Shop, newShop, refusal, rowsOf } from "./helpers/shop";
import { PASSWORD, brokenHyperdrive, workerWith } from "./helpers/worker-with";

// The one way to the business data: a transaction for one company, read-only for a read. And what happens when the
// database can't be reached, is too slow, or drops the connection at the worst moment: the person gets words they can
// act on, the log gets the cause, and nobody gets the address.

const UNREACHABLE = /^Stockroom's database isn't reachable right now\. Nothing was changed\. Try again in a moment\. \(ref [0-9a-f-]{36}\)$/;

const ADD_SUPPLIER = sql`INSERT INTO public.suppliers (org_id, supplier_number, name) VALUES ($1, $2, $3)`;
const COUNT = sql`SELECT count(*)::integer AS n FROM public.suppliers WHERE org_id = $1`;

let scope: { orgId: string; requestId: string };
beforeEach(() => {
  scope = { orgId: uniqueId("db"), requestId: `req-${uniqueId("db")}` };
});

let logs: Logs | undefined;
afterEach(() => {
  logs?.restore();
  logs = undefined;
});

/** What neither the person nor the log may ever see: the password, and the address it belongs to. */
function expectNothingSecret(text: string): void {
  for (const secret of [PASSWORD, "postgresql://", new URL(env.HYPERDRIVE.connectionString).host]) expect(text).not.toContain(secret);
}

describe("a transaction", () => {
  it("is saved when its work is done, and leaves nothing when its work fails", async () => {
    await withTenant(scope, "write", (db) => db.query(ADD_SUPPLIER, 1, "Saved"));
    const failing = withTenant(scope, "write", async (db) => {
      await db.query(ADD_SUPPLIER, 2, "Not saved");
      throw new Error("the work failed");
    });
    // The work's own error comes back as it is. It says nothing about the connection.
    await expect(failing).rejects.toThrow("the work failed");
    expect(await withTenant(scope, "read", (db) => db.query(COUNT))).toEqual([{ n: 1 }]);
  });

  it("for a read can't change anything", async () => {
    await expect(withTenant(scope, "read", (db) => db.query(ADD_SUPPLIER, 1, "Sneaky"))).rejects.toMatchObject({ code: "25006" });
  });

  it("for a read sees one moment, however long it takes", async () => {
    await withTenant(scope, "read", async (db) => {
      expect(await db.query(COUNT)).toEqual([{ n: 0 }]);
      await withTenant(scope, "write", (other) => other.query(ADD_SUPPLIER, 1, "Meanwhile"));
      expect(await db.query(COUNT)).toEqual([{ n: 0 }]);
    });
    expect(await withTenant(scope, "read", (db) => db.query(COUNT))).toEqual([{ n: 1 }]);
  });

  it("ends when a query takes longer than five seconds, and says that the database was too slow", async () => {
    logs = watchLogs();
    const slow = withTenant(scope, "read", (db) => db.query(sql`SELECT pg_sleep(20), $1::text`));
    await expect(slow).rejects.toMatchObject({ name: "DatabaseUnavailableError", kind: "timeout" });
    expect(logs.lines()).toMatchObject([{ event: "db_error", kind: "timeout", code: "57014" }]);
  });
});

describe("the text of a query", () => {
  it("is fixed: a value can't be written into it, not even past the type", () => {
    const name = "x'; DROP TABLE public.suppliers; --" as never;
    expect(() => sql`SELECT ${name}`).toThrow("SQL text must be fixed.");
  });

  it("takes values as data, whatever they look like", async () => {
    const name = `'); DROP TABLE public.suppliers; --`;
    await withTenant(scope, "write", (db) => db.query(ADD_SUPPLIER, 1, name));
    const rows = await withTenant(scope, "read", (db) => db.query(sql`SELECT name FROM public.suppliers WHERE org_id = $1 AND name = $2`, name));
    expect(rows).toEqual([{ name }]);
  });
});

describe("a database that can't be reached", () => {
  it.each(["closed port", "unknown user"] as const)(
    "(%s) gives the person a short message with a reference, and the log the cause without the address",
    async (broken) => {
      logs = watchLogs();
      const failing = withTenant(scope, "read", async () => "never", brokenHyperdrive(broken));
      const error = await failing.then(() => undefined, (thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(DatabaseUnavailableError);
      const { message, kind, reference } = error as DatabaseUnavailableError;
      expect([message, kind]).toEqual([expect.stringMatching(UNREACHABLE), "connect"]);
      expect(logs.lines()).toMatchObject([{ org: scope.orgId, request: scope.requestId, event: "db_error", ref: reference, kind: "connect" }]);
      expectNothingSecret(logs.text() + message);
      // A role that doesn't exist is named in the log, for whoever mends it, and not in the answer.
      expect(message).not.toContain("nobody_here");
    },
    30_000,
  );
});

describe("a connection that fails while it is used", () => {
  /** A client that answers everything, until this statement drops the connection. */
  function droppedAt(statement: string): TransactionClient & { sent: string[] } {
    const sent: string[] = [];
    return {
      sent,
      query: async (text) => {
        sent.push(text);
        if (text.startsWith(statement)) throw new Error("Connection terminated unexpectedly");
        return { rows: [] };
      },
    };
  }

  it("during the work means that nothing was saved", async () => {
    logs = watchLogs();
    const client = droppedAt("INSERT");
    await expect(runInTenantTransaction(client, scope, "write", (db) => db.query(ADD_SUPPLIER, 1, "x"))).rejects.toMatchObject({
      name: "DatabaseUnavailableError",
      kind: "dropped",
      message: expect.stringMatching(UNREACHABLE),
    });
    expect(client.sent).not.toContain("COMMIT");
  });

  it("at the very end of a change says that it may have been saved, and where to look first", async () => {
    logs = watchLogs();
    const failing = runInTenantTransaction(droppedAt("COMMIT"), scope, "write", (db) => db.query(ADD_SUPPLIER, 1, "x"));
    const error = await failing.then(() => undefined, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(OutcomeUnknownError);
    expect((error as Error).message).toContain("it may or may not have been saved. Look before trying again.");
    expect(logs.lines()).toMatchObject([{ org: scope.orgId, event: "db_error", outcome: "unknown" }]);

    const result = failedCallResult("receive_delivery", scope, error);
    expect(result.isError).toBe(true);
    const text = (result.content as { text: string }[])[0]!.text;
    expect(text).toContain("it may or may not have been saved.");
    expect(text).not.toContain("Nothing was changed");
    expect(text).toContain("Send the same delivery number again: a delivery is recorded once, however often it is sent.");
  });

  it("at the end of a read is only a read that failed", async () => {
    logs = watchLogs();
    await expect(runInTenantTransaction(droppedAt("COMMIT"), scope, "read", async () => "read")).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it("isn't taken for one that the work itself failed with", async () => {
    const client = droppedAt("nothing");
    const failing = runInTenantTransaction(client, scope, "write", async () => {
      throw new Error("There is no product called closed connection.");
    });
    await expect(failing).rejects.toThrow("There is no product called closed connection.");
    expect(client.sent.at(-1)).toBe("ROLLBACK");
  });
});

describe("the tools, while the database is away", () => {
  let shop: Shop;
  beforeAll(async () => {
    shop = await newShop();
  });

  it.each([
    ["show_stock", {}],
    ["show_inventory_dashboard", { parts: ["key_figures"] }],
    ["record_stock_movements", { reason: "sold", lines: [{ product: "RICE", quantity: 1 }] }],
  ])("%s says so, and nothing of the address shows", async (tool, args) => {
    logs = watchLogs();
    const client = await connectClient("modern", { token: shop.staff.token, send: workerWith({ HYPERDRIVE: brokenHyperdrive("closed port") }) });
    let answer: ToolCall;
    try {
      answer = await callOnce(client, tool, args);
    } finally {
      await client.close();
    }
    expect(refusal(answer)).toMatch(UNREACHABLE);
    expectNothingSecret(logs.text() + answer.texts.join());
    expect(await rowsOf(shop.orgId, "stock_movements")).toBeGreaterThan(0);
  }, 30_000);
});

describe("an error that nobody expected", () => {
  it("shows a reference only: no row, and not what the database said", async () => {
    const client = await appClient();
    let error: unknown;
    try {
      await runInTenantTransaction(client, scope, "write", (db) => db.query(ADD_SUPPLIER, 1, "Very Private Supplier"));
      error = await runInTenantTransaction(client, scope, "write", (db) => db.query(ADD_SUPPLIER, 1, "Very Private Supplier")).catch((thrown: unknown) => thrown);
    } finally {
      await client.end();
    }
    expect(error).toMatchObject({ code: "23505" });

    logs = watchLogs();
    const result = failedCallResult("add_supplier", scope, error);
    const { text } = (result.content as { text: string }[])[0]!;
    expect(text).toMatch(/^add_supplier failed because of a problem on the server\. \(ref [0-9a-f-]{36}\)$/);
    expect(logs.lines()).toMatchObject([{ org: scope.orgId, request: scope.requestId, event: "tool_error", code: "23505" }]);
    for (const row of ["Very Private Supplier", "suppliers_pkey", "already exists"]) expect(logs.text() + text).not.toContain(row);
  });
});
