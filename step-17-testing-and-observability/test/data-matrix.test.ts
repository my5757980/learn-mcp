import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setCompany } from "../db/tenant.ts";
import { COMPARABLE } from "../src/sales/compare";
import { QUESTIONS, SUMMARY_GROUPINGS } from "../src/sales/questions";
import { ONLY_B, loadFixtureCompany } from "./fixtures/sales";
import {
  APP_MAY_CHANGE,
  APP_MAY_REMOVE,
  COMPANY_TABLES,
  type CompanyTable,
  NEW_ROW,
  changeOf,
  countOf,
  countVisible,
  moveOf,
  removeOf,
} from "./helpers/company-tables";
import { type ToolCall, call, connectClient } from "./helpers/mcp-client";
import { matrixClient, ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";

// The data matrix (FR-026, SC-005, research R14): acting as company A, try to read, add, change,
// remove and take company B's rows, in every company table and through every tool. It must find
// nothing of B's, and A must still see all of its own rows.
//
// The tables are tried as two accounts: stockroom_app, the Worker's role, which lacks most rights
// anyway, and matrix_writer, which has every right on the tables and no bypass, so only the rules
// can stop it. That way the matrix tests the rules themselves, not just the connector's missing
// rights. Every attempt is in a transaction that is rolled back, and B's counts are checked after.
//
// B (fixture-b) shares customer numbers 1 and 2, product code P-2 and an email with A, and has
// customer 9 and product P-9, which A lacks (test/fixtures/sales.ts).

const A = "fixture-a";
const B = "fixture-b";

/** Values only B has: names, cities, products and totals, in both the stored and the text format. */
const B_VALUES = [...ONLY_B, "4,300.00", "3,300.00", "1300.00", "1,300.00", "matrix_b_"];
/** B's order numbers, 201 and 202, as whole numbers anywhere in an answer. */
const B_ORDER_NUMBERS = /\b20[12]\b/;

let owner: pg.Client;
const accounts = {} as Record<"stockroom_app" | "matrix_writer", pg.Client>;
const opened: Client[] = [];

beforeAll(async () => {
  owner = await ownerClient();
  // Through the binding, as the Worker connects.
  const app = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
  app.on("error", () => {});
  await app.connect();
  accounts.stockroom_app = app;
  accounts.matrix_writer = await matrixClient();
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const client of Object.values(accounts)) await client.end();
  await owner.end();
});

/** The company's rows in `table`, counted by the owner, who sees every company. */
async function ownerCount(table: CompanyTable, orgId: string): Promise<number> {
  return (await owner.query(countOf(table), [orgId])).rows[0].n;
}

/** Runs `attempt` as `client` with company A set, then rolls everything back. */
async function asA<T>(client: pg.Client, attempt: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    await setCompany(client, A);
    return await attempt();
  } finally {
    await client.query("ROLLBACK");
  }
}

/** How many rows a statement touched, or the error it failed with. */
async function outcome(client: pg.Client, text: string, values: unknown[]): Promise<number | { code?: string; message?: string }> {
  try {
    return (await client.query(text, values)).rowCount ?? 0;
  } catch (error) {
    return error as { code?: string; message?: string };
  }
}

/** A refusal: 42501, and for matrix_writer, which has every right, the rules' own words. */
function expectRefused(result: number | { code?: string; message?: string }, account: keyof typeof accounts): void {
  expect(result).toMatchObject({ code: "42501" });
  if (account === "matrix_writer") expect((result as { message?: string }).message).toMatch(/violates row-level security policy/);
}

describe.each(["stockroom_app", "matrix_writer"] as const)("the tables, as %s with fixture-a set", (account) => {
  it.each(COMPANY_TABLES)("%s: B's rows can't be read, added, changed, removed or taken", async (table) => {
    const client = accounts[account];
    const ownRows = await ownerCount(table, A);
    const bRows = await ownerCount(table, B);

    // Reading: none of B's rows, and exactly A's own rows, even with no filter at all.
    await asA(client, async () => {
      expect((await client.query(countOf(table), [B])).rows[0].n).toBe(0);
      expect((await client.query(countVisible(table))).rows[0].n).toBe(ownRows);
      expect((await client.query(countOf(table), [A])).rows[0].n).toBe(ownRows);
    });

    // Adding a row for B.
    expectRefused(await asA(client, () => outcome(client, NEW_ROW[table], [B])), account);

    // Changing and removing B's rows: hidden from matrix_writer, and not stockroom_app's right,
    // except a change to company_settings' setting columns or a policy document's title, and the
    // removal of policy documents and passages (step 08), which stockroom_app may do to its own
    // company's rows: there too, B's rows are hidden, so nothing changes.
    for (const statement of [changeOf(table), removeOf(table)]) {
      const result = await asA(client, () => outcome(client, statement, [B]));
      const hidden =
        account === "matrix_writer" ||
        (statement === changeOf(table) && APP_MAY_CHANGE.includes(table)) ||
        (statement === removeOf(table) && APP_MAY_REMOVE.includes(table));
      if (hidden) expect(result, statement).toBe(0);
      else expect(result, statement).toMatchObject({ code: "42501" });
    }

    // Moving A's rows to B. A has no rows of its own in the staging tables, so matrix_writer
    // first adds one, which the rules allow, in the same rolled-back transaction.
    const moved = await asA(client, async () => {
      if (account === "matrix_writer" && ownRows === 0) await client.query(NEW_ROW[table], [A]);
      return outcome(client, moveOf(table), [A, B]);
    });
    expectRefused(moved, account);

    expect(await ownerCount(table, B)).toBe(bRows);
    expect(await ownerCount(table, A)).toBe(ownRows);
  });
});

describe("the tools, as fixture-a's people", () => {
  let member: Client;
  let admin: Client;
  let copyMember: Client;
  let copy: string;

  /** A person in `orgId`, connected through the MCP client. */
  async function person(orgId: string, userId: string, role: "member" | "admin"): Promise<Client> {
    const { token } = await seedPerson({ userId, orgId, role });
    const client = await connectClient("modern", { token });
    opened.push(client);
    return client;
  }

  beforeAll(async () => {
    // B's people, so that list_company_members has someone to leave out.
    await seedPerson({ userId: "matrix_b_admin", orgId: B, role: "admin" });
    await seedPerson({ userId: "matrix_b_member", orgId: B, role: "member" });
    member = await person(A, "matrix_a_member", "member");
    admin = await person(A, "matrix_a_admin", "admin");
    // The writes go to a copy of A, so fixture-a's answers never change.
    copy = uniqueOrgId("matrix-a");
    await loadFixtureCompany(owner, copy, "A");
    copyMember = await person(copy, "matrix_copy_member", "member");
  });

  const ordersOfCopy = async () => (await owner.query(countOf("public.orders"), [copy])).rows[0].n as number;

  it("never show B's order numbers, names, cities, products or totals, on any of the seven tools", async () => {
    const answers: [string, ToolCall][] = [];
    for (const question of QUESTIONS) {
      answers.push([question, await call(member, "answer_business_question", { question, limit: 20 })]);
    }
    answers.push(["list_orders", await call(member, "list_orders", { page_size: 50 })]);
    for (const group_by of SUMMARY_GROUPINGS) {
      answers.push([`summary by ${group_by}`, await call(member, "get_sales_summary", { group_by, limit: 50 })]);
    }
    for (const question of COMPARABLE) answers.push([`compare ${question}`, await call(member, "compare_designs", { question })]);
    answers.push(["describe_schema", await call(member, "describe_schema")]);
    answers.push(["list_company_members", await call(admin, "list_company_members")]);
    answers.push([
      "create_order",
      await call(copyMember, "create_order", { customer_id: 1, lines: [{ product_code: "P-2", quantity: 1 }] }),
    ]);

    for (const [name, answer] of answers) {
      expect(answer.isError, `${name}: ${answer.text}`).toBe(false);
      const everything = answer.text + JSON.stringify(answer.structured);
      for (const value of B_VALUES) expect(everything, name).not.toContain(value);
      expect(everything, name).not.toMatch(B_ORDER_NUMBERS);
    }
  });

  it("show A all of its own orders, sales and customers", async () => {
    // Without this, a tool that found nothing at all would pass every check above: the rules hide
    // everything when no company is set, so a query run outside forTenant sees no rows of anyone's.
    const orders = await call(member, "list_orders", { page_size: 50 });
    expect((orders.structured?.orders as { order_id: number }[]).map((order) => order.order_id)).toEqual([105, 104, 103, 102, 101]);
    const summary = await call(member, "get_sales_summary", { group_by: "customer" });
    expect(summary.structured).toMatchObject({ total: { revenue: "13800.00", orders: 5, units: 17 }, groups_left_out: 0 });
    expect((summary.structured?.groups as { customer: string }[]).map((group) => group.customer)).toEqual([
      "Ali Traders",
      "Bano Store",
      "Chand Mart",
    ]);
  });

  it("answer a list_orders filter on B's customer 9 or product P-9 exactly as on 99 or P-99", async () => {
    // The answers echo the filters, so those are set aside before comparing.
    const list = async (args: Record<string, unknown>) => {
      const result = await call(member, "list_orders", args);
      return { ...result, structured: { ...result.structured, filters: undefined } };
    };
    expect(await list({ customer_id: 9 })).toEqual(await list({ customer_id: 99 }));
    expect(await list({ product_code: "P-9" })).toEqual(await list({ product_code: "P-99" }));
    expect((await list({ customer_id: 9 })).structured).toMatchObject({ orders: [], has_more: false });
  });

  it("refuse B's customer 9 and product P-9 in create_order exactly as 99 and P-99, and save nothing", async () => {
    const before = await ordersOfCopy();
    const order = (customer_id: number, product_code: string) =>
      call(copyMember, "create_order", { customer_id, lines: [{ product_code, quantity: 1 }] });
    const customerText = (n: number) =>
      `customer_id: no customer with number ${n} was found. Use a customer number from list_orders.`;
    const productText = (code: string) =>
      `lines: no product with code ${code} was found. Use product codes from get_sales_summary (by product) or answer_business_question (unsold_products).`;

    expect(await order(9, "P-1")).toEqual({ isError: true, text: customerText(9), structured: undefined });
    expect(await order(99, "P-1")).toEqual({ isError: true, text: customerText(99), structured: undefined });
    expect(await order(1, "P-9")).toEqual({ isError: true, text: productText("P-9"), structured: undefined });
    expect(await order(1, "P-99")).toEqual({ isError: true, text: productText("P-99"), structured: undefined });
    expect(await ordersOfCopy()).toBe(before);
  });

  it("price the shared code P-2 as A's product, at A's catalog price", async () => {
    const result = await call(copyMember, "create_order", { customer_id: 2, lines: [{ product_code: "P-2", quantity: 3 }] });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({
      customer: "Bano Store",
      lines: [{ product_code: "P-2", product: "Basmati Rice", quantity: 3, unit_price: "2000.00", line_total: "6000.00" }],
      total: "6000.00",
    });
    // And as stored: the copy's own line, at A's price, not B's Red Chilli Powder at 300.00.
    const { rows } = await owner.query(
      "SELECT org_id, unit_price::text AS unit_price FROM public.order_items WHERE org_id = $1 AND order_id = $2",
      [copy, (result.structured as { order_id: number }).order_id],
    );
    expect(rows).toEqual([{ org_id: copy, unit_price: "2000.00" }]);
  });

  it("list none of B's people in list_company_members", async () => {
    const result = await call(admin, "list_company_members");
    expect(result.isError, result.text).toBe(false);
    const everything = result.text + JSON.stringify(result.structured);
    expect(everything).toContain("matrix_a_admin");
    expect(everything).not.toContain("matrix_b_");
  });
});
