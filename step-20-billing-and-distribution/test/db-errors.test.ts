import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import worker from "../src/index";
import { DatabaseUnavailableError, forTenant, sql } from "../src/sales/db";
import { failedOrderResult } from "../src/tools/create-order";
import { type Send, call, connectClient } from "./helpers/mcp-client";
import { NOT_CHECKED } from "./helpers/plans";
import { defaultToken } from "./helpers/seed";
import { newDedicatedCompany, personIn } from "./helpers/tenancy";

// When the database can't be reached (SC-008, FR-024, FR-025): the person gets a short message
// with a reference to quote, the log gets the company and the same reference, and no connection
// detail (URL, user, password, stack) reaches either. Both broken URLs carry a password, so the
// test can prove it never leaks.

const PASSWORD = "not-a-real-password-7Qx";
const REFERENCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RETRYABLE = /^The sales database isn't reachable right now\. Try again in a moment\. \(ref ([0-9a-f-]{36})\)$/;
/** A request ID, as the /mcp guard makes one. From step 07 every log line carries it after the company. */
const REQUEST = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";

/** The test server's address as the connector role, changed: a closed port, or a user that doesn't exist. */
function brokenUrl(change: { port?: string; user?: string }): string {
  const url = new URL(env.TEST_OWNER_DATABASE_URL);
  url.username = change.user ?? "stockroom_app";
  if (change.port !== undefined) url.port = change.port;
  url.password = PASSWORD;
  return url.toString();
}

let logged: MockInstance<typeof console.error>;
beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => logged.mockRestore());

/** The JSON log lines written so far. */
const logLines = () => logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);

describe.each([
  { name: "a closed port", url: () => brokenUrl({ port: "1" }) },
  { name: "an unknown user", url: () => brokenUrl({ user: "nobody_here" }) },
])("forTenant, with $name", ({ url }) => {
  it("throws the retryable error, and logs the company and the reference with nothing secret", async () => {
    const error = await forTenant({ connectionString: url(), orgId: "org-errors", mode: "read", requestId: REQUEST }, ({ query }) =>
      query(sql`SELECT $1::text AS org`),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    const { message, reference, kind } = error as DatabaseUnavailableError;
    expect(kind).toBe("connect");
    expect(reference).toMatch(REFERENCE);
    expect(message).toMatch(RETRYABLE);
    expect(message).toContain(reference);
    for (const detail of [PASSWORD, "postgres", "127.0.0.1", "nobody_here", "stockroom_app"]) expect(message).not.toContain(detail);

    const line = logLines().find((entry) => entry.ref === reference);
    expect(line).toMatchObject({ org: "org-errors", request: REQUEST, event: "db_error", kind: "connect" });
    expect(Object.keys(line ?? {}).slice(0, 2)).toEqual(["org", "request"]);
    const text = JSON.stringify(line);
    expect(text).not.toContain(PASSWORD);
    // A connection string may appear in the message, but only with its user and password masked.
    expect(text).not.toMatch(/postgres(ql)?:\/\/(?!\*\*\*@)/i);
    expect(text).not.toMatch(/\n\s+at /);
  }, 20_000);
});

describe("the sales tools, when the database can't be reached", () => {
  const CALLS: [string, Record<string, unknown>][] = [
    ["answer_business_question", { question: "top_products" }],
    ["describe_schema", {}],
    ["compare_designs", { question: "top_products" }],
  ];

  /**
   * A client whose requests find one of the databases at a closed port, with a password in its address.
   * The tools read the bindings from the env of cloudflare:workers, so each request runs with it
   * overridden. withEnv replaces the whole env, so every other binding is passed on unchanged. The tools
   * read only a binding's connectionString, so that is all the stand-in has.
   */
  function clientWithout(binding: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON", token: string) {
    const down = { ...env, [binding]: { connectionString: brokenUrl({ port: "1" }) } as Hyperdrive };
    const send: Send = (request) =>
      withEnv(down, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), down, createExecutionContext()),
      ) as Promise<Response>;
    return connectClient("modern", { token, send });
  }

  it("return the retryable isError text, with the reference the log line has", async () => {
    // A dedicated company: step 20's usage check reads the plan from the shared database, which answers,
    // so each call gets as far as the company's own.
    const { token } = await personIn((await newDedicatedCompany()).orgId, "member");
    const client = await clientWithout("HYPERDRIVE_SAFFRON", token);
    try {
      for (const [name, args] of CALLS) {
        const result = await call(client, name, args);
        expect(result.isError, name).toBe(true);
        const reference = RETRYABLE.exec(result.text)?.[1];
        expect(reference, `${name}: ${result.text}`).toMatch(REFERENCE);
        const line = logLines().find((entry) => entry.ref === reference);
        expect(line, name).toMatchObject({ event: "db_error", kind: "connect", request: expect.stringMatching(REFERENCE) });
        expect(Object.keys(line ?? {}).slice(0, 2), name).toEqual(["org", "request"]);
        expect(result.text).not.toContain(PASSWORD);
      }
    } finally {
      await client.close();
    }
  }, 60_000);

  it("don't start in a shared company, whose plan can't be read either (step 20), and give the same kind of reference", async () => {
    const client = await clientWithout("HYPERDRIVE", await defaultToken());
    try {
      for (const [name, args] of CALLS) {
        const result = await call(client, name, args);
        expect(result.isError, name).toBe(true);
        const reference = NOT_CHECKED.exec(result.text)?.[1];
        expect(reference, `${name}: ${result.text}`).toMatch(REFERENCE);
        // One reference finds both lines: the refused call, and the connection that failed.
        const lines = logLines().filter((entry) => entry.ref === reference);
        expect(lines.map((line) => line.event).sort(), name).toEqual(["db_error", "usage.unreachable"]);
        expect(JSON.stringify(lines) + result.text).not.toContain(PASSWORD);
      }
    } finally {
      await client.close();
    }
  }, 60_000);
});

describe("a query that breaks a rule of the table: no business rows in logs (FR-025)", () => {
  it("logs the company, the reference and the error's code, and neither the log nor the tool shows the row", async () => {
    // A second order 101 for fixture-a, as stockroom_app through the binding. It fails on the key,
    // and forTenant rolls the transaction back, so nothing is saved.
    const error = await forTenant(
      { connectionString: env.HYPERDRIVE.connectionString, orgId: "fixture-a", mode: "write" },
      ({ query }) =>
        query(sql`
          INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_by)
          VALUES ($1, 101, date '2026-04-01', 3, 'duplicate_check')`),
    ).catch((caught: unknown) => caught);
    // 23505: unique_violation. Without row-level security, Postgres puts the row's key in the
    // error's detail: "Key (org_id, order_id)=(fixture-a, 101) already exists." With the rules on
    // the table, Postgres leaves the key out itself, so an error can't show a row the rules hide.
    expect(error).toMatchObject({ code: "23505" });
    expect((error as { detail?: string }).detail ?? "").toBe("");

    const result = failedOrderResult(error, { orgId: "fixture-a", requestId: REQUEST });
    const text = result.content[0].text;
    const reference = /\(ref ([0-9a-f-]{36})\)$/.exec(text)?.[1];
    expect(reference, text).toMatch(REFERENCE);
    expect(text).toBe(`create_order failed because of a problem on the server. (ref ${reference})`);

    const line = logLines().find((entry) => entry.ref === reference);
    expect(line).toMatchObject({ org: "fixture-a", request: REQUEST, event: "tool_error", tool: "create_order", code: "23505" });
    expect(Object.keys(line ?? {}).slice(0, 2)).toEqual(["org", "request"]);
    // The message isn't logged either, because Postgres puts stored values in some messages, such
    // as 'invalid input syntax for type integer: "..."'. The code says what went wrong.
    for (const shown of [JSON.stringify(line), text]) {
      for (const value of ["Key (", "already exists", "101", "duplicate_check", "2026-04-01", "duplicate key"]) {
        expect(shown).not.toContain(value);
      }
    }
    // And nothing was saved.
    const saved = await forTenant(
      { connectionString: env.HYPERDRIVE.connectionString, orgId: "fixture-a", mode: "read" },
      ({ query }) => query<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1 AND created_by = 'duplicate_check'`),
    );
    expect(saved).toEqual([{ n: 0 }]);
  });
});
