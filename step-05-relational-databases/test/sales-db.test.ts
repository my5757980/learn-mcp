import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { maskSecrets } from "../db/mask.ts";
import { DatabaseUnavailableError, sql, withReadOnly } from "../src/sales/db";

// The one way the Worker reads the sales data (research R2, R3 and R13): one connection per call,
// inside a read-only transaction with a 5 s statement timeout, with the company always sent as $1.
// These run as the test server's owner on purpose: even an account that may write can't write
// through withReadOnly. The read-only account itself is tested in read-only.test.ts.

const OWNER = () => env.TEST_OWNER_DATABASE_URL;

describe("withReadOnly", () => {
  it("sends the company as $1 with every query", async () => {
    const rows = await withReadOnly(OWNER(), "org-a", ({ query }) =>
      query<{ org: string }>(sql`SELECT $1::text AS org`),
    );
    expect(rows).toEqual([{ org: "org-a" }]);
  });

  it("sends the other values after the company, as $2 onwards", async () => {
    const rows = await withReadOnly(OWNER(), "org-b", ({ query }) =>
      query<{ org: string; n: number }>(sql`SELECT $1::text AS org, $2::int AS n`, 7),
    );
    expect(rows).toEqual([{ org: "org-b", n: 7 }]);
  });

  it("runs inside a read-only transaction, so a write fails even for the owner", async () => {
    await expect(
      withReadOnly(OWNER(), "org-a", ({ query }) =>
        query(sql`CREATE TABLE must_not_exist AS SELECT $1::text AS org`),
      ),
    ).rejects.toThrow(/read-only transaction/);
  });

  it("stops a query that runs past the 5 s limit, as the retryable error", async () => {
    const started = Date.now();
    const error = await withReadOnly(OWNER(), "org-a", ({ query }) =>
      query(sql`SELECT pg_sleep(7) WHERE $1::text IS NOT NULL`),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    expect((error as DatabaseUnavailableError).kind).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(7_000);
  }, 15_000);
});

describe("sql", () => {
  it("keeps the text exactly, and can't take a value", () => {
    expect(sql`SELECT 1 WHERE org_id = $1`.text).toBe("SELECT 1 WHERE org_id = $1");
    // @ts-expect-error: an interpolated value would put input into SQL text, so the type refuses it.
    expect(() => sql`SELECT ${"x"}`).toThrow(/fixed/);
  });
});

describe("maskSecrets", () => {
  it("hides the user and password of a connection string, and any password setting", () => {
    expect(maskSecrets("failed: postgresql://reader:s3cret@ep-x-pooler.neon.tech/neondb")).toBe(
      "failed: postgresql://***@ep-x-pooler.neon.tech/neondb",
    );
    expect(maskSecrets("postgres://u:p@h/d and password=abc")).toBe("postgres://***@h/d and password=***");
  });
});
