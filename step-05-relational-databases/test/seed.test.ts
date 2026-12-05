import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED_ID_PATTERN, SEED_TABLES, seedCompany } from "../db/seed.ts";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { ID_PATTERN } from "../src/tenant";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// The seed (FR-013, SC-001): it copies the demo company's data into a company someone signed in
// with, so the tools have sales to answer from. Each test seeds a new company of its own.

let client: pg.Client;
beforeAll(async () => {
  client = await ownerClient();
});
afterAll(async () => {
  await client.end();
});

async function countsFor(orgId: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of SEED_TABLES) {
    // The table names are constants from db/seed.ts, never input.
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`, [orgId]);
    counts[table] = rows[0].n;
  }
  return counts;
}

describe("seedCompany", () => {
  it("copies every demo table into a new company, with the same counts", async () => {
    const orgId = uniqueOrgId("seed");
    const demo = await countsFor(DEMO_COMPANY);
    expect(Object.values(demo).every((n) => n > 0)).toBe(true);
    expect(await seedCompany(client, orgId)).toEqual({ copied: true, counts: demo });
    expect(await countsFor(orgId)).toEqual(demo);
  });

  it("copies the rows themselves, changing only the company", async () => {
    const orgId = uniqueOrgId("seed");
    await seedCompany(client, orgId);
    for (const query of [
      "SELECT order_id, product_code, quantity, unit_price::text FROM public.order_items WHERE org_id = $1 ORDER BY 1, 2",
      "SELECT customer_id, name, email, city FROM public.customers WHERE org_id = $1 ORDER BY 1",
      "SELECT entity, entity_key, field, kept_value, replaced_value, rows_affected FROM staging.resolved_conflicts WHERE org_id = $1 ORDER BY 1, 2, 3, 5",
    ]) {
      const demo = (await client.query(query, [DEMO_COMPANY])).rows;
      expect((await client.query(query, [orgId])).rows).toEqual(demo);
    }
  });

  it("copies nothing the second time, and says how many orders the company already has", async () => {
    const orgId = uniqueOrgId("seed");
    await seedCompany(client, orgId);
    const demo = await countsFor(DEMO_COMPANY);
    expect(await seedCompany(client, orgId)).toEqual({ copied: false, existingOrders: demo["public.orders"] });
    expect(await countsFor(orgId)).toEqual(demo);
  });

  it.each(["bad id!", "", "x".repeat(65), "org a", "org/a"])("refuses the company ID %j", async (orgId) => {
    await expect(seedCompany(client, orgId)).rejects.toThrow(/company ID/);
  });

  it("checks IDs with the same pattern as the Worker", () => {
    expect(SEED_ID_PATTERN.source).toBe(ID_PATTERN.source);
    expect(SEED_ID_PATTERN.flags).toBe(ID_PATTERN.flags);
  });
});
