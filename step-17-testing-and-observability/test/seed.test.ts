import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations } from "../db/runner.ts";
import { SEED_ID_PATTERN, SEED_TABLES, removeDemoCompany, seedCompany } from "../db/seed.ts";
import { setCompany } from "../db/tenant.ts";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { ID_PATTERN } from "../src/tenant";
import { inRolledBackTransaction, matrixClient, ownerClient, scratchDatabase, uniqueOrgId } from "./helpers/pg";

// The seed (FR-013, FR-024, SC-013): it copies the demo company's data into a company someone
// signed in with, so the tools have sales to answer from. Each test seeds a new company of its own.
//
// The seed runs as matrix_writer, which is held to the rules (research R19): on Neon the owner
// bypasses them, so only an account without the bypass proves the seed works with the rules forced.
// The owner's client only reads, to count what each company holds.

let client: pg.Client;
let writer: pg.Client;
beforeAll(async () => {
  client = await ownerClient();
  writer = await matrixClient();
});
afterAll(async () => {
  await writer.end();
  await client.end();
});

async function countsFor(orgId: string, reader: pg.Client = client): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of SEED_TABLES) {
    // The table names are constants from db/seed.ts, never input.
    const { rows } = await reader.query(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`, [orgId]);
    counts[table] = rows[0].n;
  }
  return counts;
}

describe("seedCompany, held to the rules", () => {
  it("copies step 05's row counts into a new company, 8 of 8 tables", async () => {
    const orgId = uniqueOrgId("seed");
    const demo = await countsFor(DEMO_COMPANY);
    expect(Object.keys(demo)).toHaveLength(8);
    expect(Object.values(demo).every((n) => n > 0)).toBe(true);
    expect(await seedCompany(writer, orgId)).toEqual({ copied: true, counts: demo });
    expect(await countsFor(orgId)).toEqual(demo);
  });

  it("leaves the copied rows visible only with that company set", async () => {
    const orgId = uniqueOrgId("seed");
    const copied = await seedCompany(writer, orgId);
    // Something must have been copied, or the checks below would pass on nothing.
    expect(copied).toEqual({ copied: true, counts: await countsFor(DEMO_COMPANY) });
    const none = Object.fromEntries(SEED_TABLES.map((table) => [table, 0]));
    const seenWith = (company?: string) =>
      inRolledBackTransaction(writer, async () => {
        if (company !== undefined) await setCompany(writer, company);
        return countsFor(orgId, writer);
      });
    expect(await seenWith()).toEqual(none);
    expect(await seenWith("fixture-a")).toEqual(none);
    expect(await seenWith(orgId)).toEqual(copied.copied ? copied.counts : undefined);
  });

  it("copies the rows themselves, changing only the company", async () => {
    const orgId = uniqueOrgId("seed");
    await seedCompany(writer, orgId);
    for (const query of [
      "SELECT order_id, product_code, quantity, unit_price::text FROM public.order_items WHERE org_id = $1 ORDER BY 1, 2",
      "SELECT customer_id, name, email, city FROM public.customers WHERE org_id = $1 ORDER BY 1",
      // Step 08: the products keep their one-sentence descriptions (migration 0013).
      "SELECT product_code, description FROM public.products WHERE org_id = $1 ORDER BY 1",
      "SELECT entity, entity_key, field, kept_value, replaced_value, rows_affected FROM staging.resolved_conflicts WHERE org_id = $1 ORDER BY 1, 2, 3, 5",
    ]) {
      const demo = (await client.query(query, [DEMO_COMPANY])).rows;
      expect((await client.query(query, [orgId])).rows).toEqual(demo);
    }
  });

  it("copies nothing into a company that already has orders, and says how many it has", async () => {
    const orgId = uniqueOrgId("seed");
    await seedCompany(writer, orgId);
    const demo = await countsFor(DEMO_COMPANY);
    expect(await seedCompany(writer, orgId)).toEqual({ copied: false, existingOrders: demo["public.orders"] });
    expect(await countsFor(orgId)).toEqual(demo);
  });

  it.each(["bad id!", "", "x".repeat(65), "org a", "org/a"])("refuses the company ID %j", async (orgId) => {
    await expect(seedCompany(writer, orgId)).rejects.toThrow(/company ID/);
  });

  it("checks IDs with the same pattern as the Worker", () => {
    expect(SEED_ID_PATTERN.source).toBe(ID_PATTERN.source);
    expect(SEED_ID_PATTERN.flags).toBe(ID_PATTERN.flags);
  });
});

// Step 07: a dedicated database holds only its own company's rows (FR-019, research R24). The
// migrations load the demo company everywhere, and the seed copies from it, so the setup script
// seeds the dedicated company first, then removes the demo company's rows.
describe("removeDemoCompany", () => {
  it("leaves only the seeded company's rows, and a second run copies and deletes nothing", async () => {
    const { client: scratch, drop } = await scratchDatabase();
    try {
      await applyMigrations(scratch, env.TEST_PG_MIGRATIONS, () => {});
      const orgId = uniqueOrgId("dedicated");
      const demo = await countsFor(DEMO_COMPANY, scratch);
      expect(Object.values(demo).every((n) => n > 0)).toBe(true);

      expect(await seedCompany(scratch, orgId)).toEqual({ copied: true, counts: demo });
      expect(await removeDemoCompany(scratch)).toEqual(demo);
      const none = Object.fromEntries(SEED_TABLES.map((table) => [table, 0]));
      expect(await countsFor(DEMO_COMPANY, scratch)).toEqual(none);
      expect(await countsFor(orgId, scratch)).toEqual(demo);

      expect(await seedCompany(scratch, orgId)).toEqual({ copied: false, existingOrders: demo["public.orders"] });
      expect(await removeDemoCompany(scratch)).toEqual(none);
      expect(await countsFor(orgId, scratch)).toEqual(demo);
    } finally {
      await drop();
    }
  }, 60_000);
});
