import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { maskSecrets } from "../db/mask.ts";
import { COMPANY_ID_PATTERN } from "../db/tenant.ts";
import { type TenantConnection, forTenant, runInTenantTransaction, sql } from "../src/sales/db";
import { ID_PATTERN } from "../src/tenant";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// The one way the tools reach the sales data (README prompt 6; research R1; FR-022 and FR-023):
// one connection per call and one transaction, with the company set by set_config(..., $1, true)
// right after BEGIN and sent as $1 with every business query. These run as the test server's
// owner on purpose: even a role that may write can't write through a "read" call. The connector
// role itself, and its 5 s statement timeout, are tested in connector-role.test.ts.

const read = (orgId: string): TenantConnection => ({ connectionString: env.TEST_OWNER_DATABASE_URL, orgId, mode: "read" });
const write = (orgId: string): TenantConnection => ({ ...read(orgId), mode: "write" });

/** Company IDs that src/tenant.ts would refuse: empty, too long, or with a character outside the set. */
const BAD_COMPANY_IDS = ["", "x".repeat(65), "has space", "o'brien", "a;b", "a\nb"];

describe("forTenant", () => {
  it("sets the company for the transaction, and sends it as $1", async () => {
    const rows = await forTenant(read("fixture-a"), ({ query }) =>
      query<{ org: string; setting: string }>(
        sql`SELECT $1::text AS org, current_setting('app.tenant_id', true) AS setting`,
      ),
    );
    expect(rows).toEqual([{ org: "fixture-a", setting: "fixture-a" }]);
  });

  it("sends the other values after the company, as $2 onwards", async () => {
    const rows = await forTenant(read("fixture-b"), ({ query }) =>
      query<{ org: string; n: number }>(sql`SELECT $1::text AS org, $2::int AS n`, 7),
    );
    expect(rows).toEqual([{ org: "fixture-b", n: 7 }]);
  });

  it("opens a read-only transaction in read mode, so a write fails even for the owner", async () => {
    const mode = await forTenant(read("fixture-a"), ({ query }) =>
      query<{ read_only: string }>(sql`SELECT current_setting('transaction_read_only') AS read_only WHERE $1::text IS NOT NULL`),
    );
    expect(mode).toEqual([{ read_only: "on" }]);

    // A new company, so that even a broken guard couldn't touch the fixtures.
    const error = await forTenant(read(uniqueOrgId("readonly")), ({ query }) =>
      query(sql`INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'RO', 'Must not exist')`),
    ).catch((caught: unknown) => caught);
    // 25006: read_only_sql_transaction.
    expect((error as { code?: string }).code).toBe("25006");
  });

  it("opens a read-write transaction in write mode", async () => {
    const rows = await forTenant(write("fixture-a"), async ({ query, catalog }) => {
      // A temporary table dropped at COMMIT: the write is real, and leaves nothing behind.
      await catalog(sql`CREATE TEMPORARY TABLE write_check (org text) ON COMMIT DROP`);
      return query<{ org: string; read_only: string }>(
        sql`INSERT INTO write_check VALUES ($1) RETURNING org, current_setting('transaction_read_only') AS read_only`,
      );
    });
    expect(rows).toEqual([{ org: "fixture-a", read_only: "off" }]);
  });

  it("leaves no company set on the connection once the transaction ends", async () => {
    const client = await ownerClient();
    try {
      await runInTenantTransaction(client, read("fixture-a"), ({ query }) => query(sql`SELECT $1::text AS org`));
      const { rows } = await client.query<{ setting: string | null }>(
        "SELECT current_setting('app.tenant_id', true) AS setting",
      );
      // NULL if the setting never existed on this connection, '' once a local value has ended.
      expect([null, ""]).toContain(rows[0]?.setting);

      // A failed call ends its transaction too, so the connection can take the next call. Were the
      // failed transaction still open, this next query would itself fail (25P02).
      await expect(
        runInTenantTransaction(client, read("fixture-b"), ({ query }) => query(sql`SELECT $1::int AS not_a_number`)),
      ).rejects.toThrow();
      const after = await client.query<{ setting: string | null }>(
        "SELECT current_setting('app.tenant_id', true) AS setting",
      );
      expect([null, ""]).toContain(after.rows[0]?.setting);
    } finally {
      await client.end();
    }
  });

  it("refuses a company ID outside the pattern before sending any statement", async () => {
    const sent: string[] = [];
    const recorder = {
      query: async (text: string) => {
        sent.push(text);
        return { rows: [] };
      },
    };
    for (const orgId of BAD_COMPANY_IDS) {
      await expect(runInTenantTransaction(recorder, { orgId, mode: "read" }, async () => 1)).rejects.toThrow(
        /company ID isn't valid/,
      );
    }
    expect(sent).toEqual([]);
  });

  it("refuses a company ID outside the pattern before connecting", async () => {
    // Nothing listens on port 1. Had forTenant tried to connect, this would be a connection error.
    const nowhere = "postgresql://nobody@127.0.0.1:1/nothing?sslmode=disable";
    await expect(
      forTenant({ connectionString: nowhere, orgId: "has space", mode: "read" }, async () => 1),
    ).rejects.toThrow(/company ID isn't valid/);
  });

  it("checks company IDs with the same pattern as src/tenant.ts", () => {
    expect(COMPANY_ID_PATTERN.source).toBe(ID_PATTERN.source);
    expect(COMPANY_ID_PATTERN.flags).toBe(ID_PATTERN.flags);
    for (const orgId of BAD_COMPANY_IDS) expect(ID_PATTERN.test(orgId)).toBe(false);
  });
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
