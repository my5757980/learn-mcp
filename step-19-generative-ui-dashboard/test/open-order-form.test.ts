import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCREENS } from "../src/widgets/bundles.generated";
import { loadFixtureCompany } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";

// open_order_form (FR-008, FR-009, FR-015; contracts/mcp-tools.md, "New tool: open_order_form"),
// called through a real MCP client by people of companies made for this file: one from fixture A
// (test/fixtures/sales.ts), one with more customers and products than the form lists, and one with
// none. No test here changes fixture-a, fixture-b or the demo company.

interface FormData {
  currency: string;
  today: string;
  customers: { customer_id: number; name: string; city: string }[];
  customers_left_out: number;
  products: { product_code: string; name: string; category: string; unit_price: string }[];
  products_left_out: number;
  message?: string;
}

const HOW_TO_ORDER = "To record an order without the form, give a customer number and product codes with quantities.";

/** Fixture A's customers and products, by name. */
const FORM_A: Omit<FormData, "today"> = {
  currency: "PKR",
  customers: [
    { customer_id: 1, name: "Ali Traders", city: "Karachi" },
    { customer_id: 2, name: "Bano Store", city: "Lahore" },
    { customer_id: 3, name: "Chand Mart", city: "Karachi" },
  ],
  customers_left_out: 0,
  products: [
    { product_code: "P-2", name: "Basmati Rice", category: "Rice", unit_price: "2000.00" },
    { product_code: "P-4", name: "Bath Soap", category: "Soap", unit_price: "150.00" },
    { product_code: "P-3", name: "Black Tea", category: "Tea", unit_price: "800.00" },
    { product_code: "P-1", name: "Green Tea", category: "Tea", unit_price: "500.00" },
  ],
  products_left_out: 0,
};

const opened: Client[] = [];
let owner: pg.Client;
let orgA: string;
let rep: Client;
let boss: Client;
let people = 0;

/** A new person with `role` in `orgId`, connected through the MCP client. */
async function personIn(orgId: string, role: "member" | "admin"): Promise<Client> {
  const { token } = await seedPerson({ userId: `form_person_${++people}`, orgId, role });
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

beforeAll(async () => {
  owner = await ownerClient();
  orgA = uniqueOrgId("form-a");
  await loadFixtureCompany(owner, orgA, "A");
  rep = await personIn(orgA, "member");
  boss = await personIn(orgA, "admin");
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

const open = (client: Client, args: Record<string, unknown> = {}) => call(client, "open_order_form", args);
const today = () => new Date().toISOString().slice(0, 10);

describe("open_order_form", () => {
  it("gives the company's customers and products by name, with the currency and today's date", async () => {
    const result = await open(rep);
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toEqual({ ...FORM_A, today: today() });
  });

  it("gives an admin the same as a member", async () => {
    const result = await open(boss);
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toEqual({ ...FORM_A, today: today() });
  });

  it("lists every customer and product in its text, names as data, and says how to order without the form", async () => {
    const { text } = await open(rep);
    for (const line of [
      '1 "Ali Traders", "Karachi"',
      '2 "Bano Store", "Lahore"',
      '3 "Chand Mart", "Karachi"',
      'P-2 "Basmati Rice", "Rice", 2,000.00 PKR',
      'P-4 "Bath Soap", "Soap", 150.00 PKR',
      'P-3 "Black Tea", "Tea", 800.00 PKR',
      'P-1 "Green Tea", "Tea", 500.00 PKR',
    ]) {
      expect(text.split("\n"), line).toContain(line);
    }
    expect(text.trimEnd().endsWith(HOW_TO_ORDER)).toBe(true);
  });

  it("never gives an email field or an email address", async () => {
    const result = await open(rep);
    expect(JSON.stringify(result.structured)).not.toContain("email");
    expect(JSON.stringify(result.structured)).not.toContain("@");
    expect(result.text).not.toContain("@");
  });

  it("lists at most 100 customers and 100 products, by name, and counts the rest", async () => {
    const orgId = uniqueOrgId("form-many");
    await owner.query("INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'C-1', 'Bulk goods')", [orgId]);
    // Names padded to three digits, so their order by name is their order by number.
    await owner.query(
      `INSERT INTO public.customers (org_id, customer_id, name, email, city)
       SELECT $1::text, n, 'Customer ' || lpad(n::text, 3, '0'), 'c' || n || '@example.com', 'Karachi'
       FROM generate_series(1, 130) AS n`,
      [orgId],
    );
    await owner.query(
      `INSERT INTO public.products (org_id, product_code, name, category_code, list_price)
       SELECT $1::text, 'P-' || n, 'Product ' || lpad(n::text, 3, '0'), 'C-1', 100.00 FROM generate_series(1, 120) AS n`,
      [orgId],
    );
    const result = await open(await personIn(orgId, "member"));
    expect(result.isError, result.text).toBe(false);
    const data = result.structured as unknown as FormData;
    expect(data.customers).toHaveLength(100);
    expect([data.customers[0].name, data.customers[99].name]).toEqual(["Customer 001", "Customer 100"]);
    expect(data.customers_left_out).toBe(30);
    expect(data.products).toHaveLength(100);
    expect([data.products[0].product_code, data.products[99].product_code]).toEqual(["P-1", "P-100"]);
    expect(data.products_left_out).toBe(20);
    expect(data.message).toBe(
      "Only the first 100 customers and the first 100 products by name are listed. For one that isn't, give its " +
        "customer number or product code in the chat.",
    );
    expect(result.text).toContain("30 more customers not listed.");
    expect(result.text).toContain("20 more products not listed.");
  });

  it("says so when the company has no customers or products yet", async () => {
    const result = await open(await personIn(uniqueOrgId("form-empty"), "member"));
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ customers: [], customers_left_out: 0, products: [], products_left_out: 0 });
    const message = "This company has no customers or products yet, so the form can't record an order.";
    expect((result.structured as unknown as FormData).message).toBe(message);
    expect(result.text).toContain(message);
  });

  it("refuses any argument, saying which", async () => {
    for (const args of [{ customer_id: 1 }, { limit: 5 }]) {
      const result = await open(rep, args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect(result.text).toMatch(new RegExp(`${Object.keys(args)[0]}|Unrecognized`));
      expect(result.structured).toBeUndefined();
    }
  });

  it("is read-only and idempotent, takes no arguments, and links the order form", async () => {
    const { tools } = await rep.listTools();
    const listed = tools.find((tool) => tool.name === "open_order_form");
    expect(listed?.title).toBe("Open the order form");
    expect(listed?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(listed?.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    expect(Object.keys(listed?.inputSchema.properties ?? {})).toEqual([]);
    expect(listed?._meta).toMatchObject({
      ui: { resourceUri: SCREENS["order-form"].uri },
      "ui/resourceUri": SCREENS["order-form"].uri,
    });
    expect(listed?.description).toMatch(/^Opens a form in the chat for recording a new order/);
    expect(listed?.description).toContain("Don't call `create_order` for an order the person is entering in the form.");
  });
});
