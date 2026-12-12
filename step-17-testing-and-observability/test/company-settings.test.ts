import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ToolCall, call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "./helpers/pg";
import { newDedicatedCompany, personIn } from "./helpers/tenancy";

// Company settings (FR-021 to FR-025, SC-005; contracts/mcp-tools.md; research R9): any member reads
// them, only an admin changes them, and each company's live in its own database, under the rules,
// with a copy in KV under org:<company>:settings that an update clears. Every test uses companies
// made for it, so no shared company's settings change.

const DEFAULTS = {
  currency: "PKR",
  fiscal_year_start: 7,
  fiscal_year_start_name: "July",
  sales_threshold: null,
  note: "Amounts are shown in this currency. Nothing is converted.",
};
const DEFAULT_TEXT =
  "This company's settings: currency PKR, fiscal year starts in July, no sales threshold set. Amounts are shown in " +
  "this currency; nothing is converted.";

const opened: Client[] = [];
let owner: pg.Client;
let saffron: pg.Client;

beforeAll(async () => {
  owner = await ownerClient();
  saffron = await saffronOwnerClient();
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await saffron.end();
  await owner.end();
});

/** A new company, and a connected person in it with `role`. */
async function personInNewCompany(role: "member" | "admin", orgId = uniqueOrgId("settings")): Promise<{ orgId: string; client: Client }> {
  const { token } = await personIn(orgId, role);
  const client = await connectClient("modern", { token });
  opened.push(client);
  return { orgId, client };
}

/** A connected person for a company that already exists. */
async function personInCompany(orgId: string, role: "member" | "admin"): Promise<Client> {
  const client = await connectClient("modern", { token: (await personIn(orgId, role)).token });
  opened.push(client);
  return client;
}

const read = (client: Client) => call(client, "get_company_settings");
const update = (client: Client, args: Record<string, unknown>) => call(client, "update_company_settings", args);

/** A successful answer's structured content. */
function saved(result: ToolCall): Record<string, unknown> {
  expect(result.isError, result.text).toBe(false);
  return result.structured ?? {};
}

/** The company's settings rows in one database, counted by its owner, who sees every company. */
async function rowsIn(database: pg.Client, orgId: string): Promise<number> {
  return (await database.query<{ n: number }>("SELECT count(*)::int AS n FROM public.company_settings WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

const cacheKey = (orgId: string) => `org:${orgId}:settings`;

describe("get_company_settings", () => {
  it("gives a company with no settings row the defaults: PKR, July and no threshold", async () => {
    const { client } = await personInNewCompany("member");
    const result = await read(client);
    expect(saved(result)).toEqual(DEFAULTS);
    expect(result.text).toBe(DEFAULT_TEXT);
  });
});

describe("update_company_settings", () => {
  it("refuses a member with the needs-an-admin message, and changes nothing", async () => {
    const { orgId, client } = await personInNewCompany("member");
    const result = await update(client, { sales_threshold: "5000" });
    expect(result.isError).toBe(true);
    expect(result.text).toBe("Only company admins can change this company's settings. Your role in this company is member.");
    expect(result.structured).toBeUndefined();
    expect(await rowsIn(owner, orgId)).toBe(0);
    expect(saved(await read(client))).toEqual(DEFAULTS);
  });

  it("saves an admin's change, answers with the saved settings and what changed, and keeps the fields not sent", async () => {
    const { orgId, client } = await personInNewCompany("admin");
    const threshold = await update(client, { sales_threshold: "10000" });
    expect(saved(threshold)).toEqual({ ...DEFAULTS, sales_threshold: "10000.00", changed: ["sales_threshold"] });
    expect(threshold.text).toBe("Saved. Sales threshold: 10,000.00 PKR (was not set). Larger orders are now marked in list_orders.");

    const currency = await update(client, { currency: "USD" });
    expect(saved(currency)).toEqual({ ...DEFAULTS, currency: "USD", sales_threshold: "10000.00", changed: ["currency"] });
    expect(currency.text).toMatch(/^Saved\. Currency: USD \(was PKR\)\./);
    expect(currency.text).toContain("converted");

    expect(saved(await read(client))).toEqual({ ...DEFAULTS, currency: "USD", sales_threshold: "10000.00" });
    expect(await rowsIn(owner, orgId)).toBe(1);

    const cleared = await update(client, { sales_threshold: null });
    expect(saved(cleared)).toEqual({ ...DEFAULTS, currency: "USD", changed: ["sales_threshold"] });
  });

  it("lets the last of two updates win", async () => {
    const { client } = await personInNewCompany("admin");
    saved(await update(client, { fiscal_year_start: 1 }));
    saved(await update(client, { fiscal_year_start: 4 }));
    expect(saved(await read(client))).toMatchObject({ fiscal_year_start: 4, fiscal_year_start_name: "April" });
  });

  it("says so when the values were already set, and changes nothing", async () => {
    const { client } = await personInNewCompany("admin");
    const result = await update(client, { currency: "PKR", fiscal_year_start: 7 });
    expect(saved(result)).toEqual({ ...DEFAULTS, changed: [] });
    expect(result.text).toMatch(/^Nothing changed/);
  });

  describe("refuses in its input schema, before anything is saved", () => {
    let orgId: string;
    let admin: Client;
    beforeAll(async () => {
      ({ orgId, client: admin } = await personInNewCompany("admin"));
    });

    it.each<[string, Record<string, unknown>, RegExp]>([
      ["the currency XYZ", { currency: "XYZ" }, /currency/],
      ["the month 0", { fiscal_year_start: 0 }, /fiscal_year_start/],
      ["the month 13", { fiscal_year_start: 13 }, /fiscal_year_start/],
      ["the threshold -5", { sales_threshold: "-5" }, /sales_threshold/],
      ["the threshold 0", { sales_threshold: "0" }, /sales_threshold/],
      ["the threshold 10.001", { sales_threshold: "10.001" }, /sales_threshold/],
      ["a threshold given as a number", { sales_threshold: 10000 }, /sales_threshold/],
      ["no field at all", {}, /at least one/],
    ])("%s", async (_case, args, named) => {
      const result = await update(admin, args);
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(named);
      expect(result.structured).toBeUndefined();
      expect(await rowsIn(owner, orgId)).toBe(0);
    });
  });
});

describe("the cached copy", () => {
  it("is kept under org:<company>:settings for 60 seconds after a read", async () => {
    const { orgId, client } = await personInNewCompany("member");
    const before = Math.floor(Date.now() / 1000);
    saved(await read(client));
    const after = Math.ceil(Date.now() / 1000);
    expect(await env.CACHE.get(cacheKey(orgId), "json")).toEqual({ currency: "PKR", fiscal_year_start: 7, sales_threshold: null });
    const { keys } = await env.CACHE.list({ prefix: cacheKey(orgId) });
    expect(keys).toHaveLength(1);
    expect(keys[0].expiration).toBeGreaterThanOrEqual(before + 60);
    expect(keys[0].expiration).toBeLessThanOrEqual(after + 60);
  });

  it("is used instead of the database while it lasts", async () => {
    // A value no database row has: only the cached copy can give it.
    const { orgId, client } = await personInNewCompany("member");
    await env.CACHE.put(cacheKey(orgId), JSON.stringify({ currency: "SAR", fiscal_year_start: 2, sales_threshold: "1.50" }), {
      expirationTtl: 60,
    });
    expect(saved(await read(client))).toMatchObject({ currency: "SAR", fiscal_year_start: 2, sales_threshold: "1.50" });
  });

  it.each(["not json", '{"currency":"XYZ","fiscal_year_start":7,"sales_threshold":null}', '{"currency":"PKR"}'])(
    "is replaced when it holds %s",
    async (bad) => {
      const { orgId, client } = await personInNewCompany("member");
      await env.CACHE.put(cacheKey(orgId), bad, { expirationTtl: 60 });
      expect(saved(await read(client))).toEqual(DEFAULTS);
      expect(await env.CACHE.get(cacheKey(orgId), "json")).toEqual({ currency: "PKR", fiscal_year_start: 7, sales_threshold: null });
    },
  );

  it("is deleted by an update, and the next read fills it with the new values; another company's stays", async () => {
    const { orgId, client: admin } = await personInNewCompany("admin");
    const { orgId: otherId, client: other } = await personInNewCompany("member");
    saved(await read(admin));
    saved(await read(other));
    const othersCopy = await env.CACHE.get(cacheKey(otherId));
    expect(othersCopy).not.toBeNull();

    saved(await update(admin, { currency: "AED" }));
    expect(await env.CACHE.get(cacheKey(orgId))).toBeNull();
    expect(saved(await read(admin))).toMatchObject({ currency: "AED" });
    expect(await env.CACHE.get(cacheKey(orgId), "json")).toEqual({ currency: "AED", fiscal_year_start: 7, sales_threshold: null });

    expect(await env.CACHE.get(cacheKey(otherId))).toBe(othersCopy);
    expect(saved(await read(other))).toEqual(DEFAULTS);
  });

  it("is seen at once by another person of the same company after an update", async () => {
    const { orgId, client: admin } = await personInNewCompany("admin");
    const member = await personInCompany(orgId, "member");
    saved(await read(member));
    saved(await update(admin, { fiscal_year_start: 1 }));
    expect(saved(await read(member))).toMatchObject({ fiscal_year_start: 1, fiscal_year_start_name: "January" });
  });
});

describe("the dedicated tier", () => {
  it("keeps a dedicated company's settings in its own database, not in the shared one", async () => {
    const company = await newDedicatedCompany();
    const client = await connectClient("modern", { token: company.token });
    opened.push(client);
    saved(await update(client, { fiscal_year_start: 1 }));
    expect(await rowsIn(saffron, company.orgId)).toBe(1);
    expect(await rowsIn(owner, company.orgId)).toBe(0);
    expect(saved(await read(client))).toMatchObject({ fiscal_year_start: 1 });
  });
});
