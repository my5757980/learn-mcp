import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPECTED_A, EXPECTED_B, ONLY_A, ONLY_B, PERIOD_B } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { seedPerson } from "./helpers/seed";

// Each company sees only its own sales (FR-008, FR-019, SC-005). Company B reuses one of A's
// emails and one of A's product codes, so a query that forgot the company would mix them up.

const QUESTIONS = Object.keys(EXPECTED_A);

let a: Client;
let b: Client;
beforeAll(async () => {
  a = await connectClient("modern", { token: (await seedPerson({ userId: "iso_a", orgId: "fixture-a" })).token });
  b = await connectClient("modern", { token: (await seedPerson({ userId: "iso_b", orgId: "fixture-b" })).token });
});
afterAll(async () => {
  await a.close();
  await b.close();
});

const ask = (client: Client, args: Record<string, unknown>) => call(client, "answer_business_question", args);
const everything = (result: { text: string; structured: unknown }) => result.text + JSON.stringify(result.structured);
const orderIds = (result: { structured: Record<string, unknown> | undefined }) =>
  ((result.structured?.rows ?? []) as Record<string, unknown>[]).flatMap((row) => (row.order_id === undefined ? [] : [row.order_id]));

describe("two companies", () => {
  it.each(QUESTIONS)("keep %s to their own data", async (question) => {
    const fromA = await ask(a, { question, limit: 20 });
    const fromB = await ask(b, { question, limit: 20 });
    for (const name of ONLY_B) expect(everything(fromA)).not.toContain(name);
    for (const name of ONLY_A) expect(everything(fromB)).not.toContain(name);
    for (const id of orderIds(fromA)) expect([101, 102, 103, 104, 105]).toContain(id);
    for (const id of orderIds(fromB)) expect([201, 202]).toContain(id);
  });

  it("each see their own product under the shared product code", async () => {
    const products = async (client: Client) =>
      ((await ask(client, { question: "top_products" })).structured?.rows as Record<string, unknown>[]).find((row) => row.product_code === "P-2");
    expect(await products(a)).toMatchObject({ product: "Basmati Rice", revenue: "5600.00", units: 3 });
    expect(await products(b)).toMatchObject({ product: "Red Chilli Powder", revenue: "3300.00", units: 11 });
  });

  it("each see their own customer under the shared email", async () => {
    const fromA = await ask(a, { question: "best_customers" });
    const fromB = await ask(b, { question: "best_customers" });
    expect(fromA.structured?.rows).toEqual(EXPECTED_A.best_customers.rows);
    expect(fromB.structured).toMatchObject({ period: PERIOD_B, rows: EXPECTED_B.best_customers.rows });
    expect((await ask(b, { question: "top_products" })).structured?.rows).toEqual(EXPECTED_B.top_products.rows);
  });
});
