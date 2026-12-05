import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import worker from "../src/index";
import { DatabaseUnavailableError, sql, withReadOnly } from "../src/sales/db";
import { type Send, call, connectClient } from "./helpers/mcp-client";
import { defaultToken } from "./helpers/seed";

// When the database can't be reached (SC-008, FR-024, FR-025): the person gets a short message
// with a reference to quote, the log gets the company and the same reference, and no connection
// detail (URL, user, password, stack) reaches either. Both broken URLs carry a password, so the
// test can prove it never leaks.

const PASSWORD = "not-a-real-password-7Qx";
const REFERENCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RETRYABLE = /^The sales database isn't reachable right now\. Try again in a moment\. \(ref ([0-9a-f-]{36})\)$/;

/** The test database's URL, changed: a closed port, or a user that doesn't exist. */
function brokenUrl(change: { port?: string; user?: string }): string {
  const url = new URL(env.DATABASE_URL);
  if (change.port !== undefined) url.port = change.port;
  if (change.user !== undefined) url.username = change.user;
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
])("withReadOnly, with $name", ({ url }) => {
  it("throws the retryable error, and logs the company and the reference with nothing secret", async () => {
    const error = await withReadOnly(url(), "org-errors", ({ query }) => query(sql`SELECT $1::text AS org`)).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    const { message, reference, kind } = error as DatabaseUnavailableError;
    expect(kind).toBe("connect");
    expect(reference).toMatch(REFERENCE);
    expect(message).toMatch(RETRYABLE);
    expect(message).toContain(reference);
    for (const detail of [PASSWORD, "postgres", "127.0.0.1", "nobody_here", "stockroom_reader"]) expect(message).not.toContain(detail);

    const line = logLines().find((entry) => entry.ref === reference);
    expect(line).toMatchObject({ org: "org-errors", event: "db_error", kind: "connect" });
    expect(Object.keys(line ?? {})[0]).toBe("org");
    const text = JSON.stringify(line);
    expect(text).not.toContain(PASSWORD);
    // A connection string may appear in the message, but only with its user and password masked.
    expect(text).not.toMatch(/postgres(ql)?:\/\/(?!\*\*\*@)/i);
    expect(text).not.toMatch(/\n\s+at /);
  }, 20_000);
});

describe("the sales tools, when the database can't be reached", () => {
  it("return the retryable isError text, with the reference the log line has", async () => {
    const ctx = createExecutionContext();
    const broken = brokenUrl({ port: "1" });
    // The tools read DATABASE_URL from the env of cloudflare:workers, so the request runs with it
    // overridden. withEnv replaces the whole env, so every other binding is passed on unchanged.
    const send: Send = (request) =>
      withEnv({ ...env, DATABASE_URL: broken }, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx),
      ) as Promise<Response>;
    const client = await connectClient("modern", { token: await defaultToken(), send });
    try {
      const calls: [string, Record<string, unknown>][] = [
        ["answer_business_question", { question: "top_products" }],
        ["describe_schema", {}],
        ["compare_designs", { question: "top_products" }],
      ];
      for (const [name, args] of calls) {
        const result = await call(client, name, args);
        expect(result.isError, name).toBe(true);
        const reference = RETRYABLE.exec(result.text)?.[1];
        expect(reference, `${name}: ${result.text}`).toMatch(REFERENCE);
        expect(logLines().find((entry) => entry.ref === reference), name).toMatchObject({ event: "db_error", kind: "connect" });
        expect(result.text).not.toContain(PASSWORD);
      }
    } finally {
      await client.close();
    }
  }, 60_000);
});
