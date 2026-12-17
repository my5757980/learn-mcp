import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ToolCall, call, connectClient } from "./helpers/mcp-client";
import { SHARED_ORG, newSharedCompany, tokenFor } from "./helpers/tenancy";

// Money carries the company's currency (FR-026; contracts/mcp-tools.md, "What changes in step 06's
// tools"): after an admin sets USD, every tool that shows an amount labels it USD, in its output
// and its text, and no amount changes, because nothing is converted. Another company, in the same
// run, still sees PKR.

/** The tools that show amounts, with arguments that give the same answer every time. */
const READS: [string, Record<string, unknown>][] = [
  ["list_orders", {}],
  ["get_sales_summary", { group_by: "product" }],
  ["answer_business_question", { question: "top_products" }],
  ["compare_designs", { question: "top_products" }],
];
const ORDER = { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] };

const opened: Client[] = [];
let admin: Client;
const before = new Map<string, ToolCall>();
let orderBefore: ToolCall;

/** A connected client for this token. */
async function connected(token: string): Promise<Client> {
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

beforeAll(async () => {
  const company = await newSharedCompany();
  admin = await connected(company.token);
  // Before the change: one order, then every answer, all in PKR.
  orderBefore = await call(admin, "create_order", ORDER);
  for (const [name, args] of READS) before.set(name, await call(admin, name, args));
  const changed = await call(admin, "update_company_settings", { currency: "USD" });
  if (changed.isError) throw new Error(`The currency change failed: ${changed.text}`);
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

describe("after the company's currency becomes USD", () => {
  it("answered in PKR before the change", () => {
    expect(orderBefore.structured?.currency, orderBefore.text).toBe("PKR");
    for (const [name] of READS) expect(before.get(name)?.structured?.currency, name).toBe("PKR");
  });

  it.each(READS)("%s labels its amounts USD, and every amount stays the same", async (name, args) => {
    const after = await call(admin, name, args);
    expect(after.isError, `${name}: ${after.text}`).toBe(false);
    expect(after.structured).toEqual({ ...before.get(name)?.structured, currency: "USD" });
    expect(after.text).toContain("(USD)");
    expect(after.text).not.toContain("PKR");
  });

  it("create_order records the order in USD, at the same prices", async () => {
    const after = await call(admin, "create_order", ORDER);
    expect(after.isError, after.text).toBe(false);
    expect(after.structured?.currency).toBe("USD");
    expect(after.text).toContain("(USD)");
    expect(after.structured?.lines).toEqual(orderBefore.structured?.lines);
    expect(after.structured?.total).toBe(orderBefore.structured?.total);
  });

  it("leaves another company in PKR", async () => {
    const other = await connected(await tokenFor(SHARED_ORG));
    const result = await call(other, "list_orders");
    expect(result.structured?.currency).toBe("PKR");
    expect(result.text.split("\n")[0]).toContain("(PKR)");
  });
});
