import type { Client } from "@modelcontextprotocol/client";
import { recordOpening } from "../../src/inventory/movements";
import { type NewProduct, addProducts } from "../../src/inventory/new-products";
import { addSupplier, savePrices } from "../../src/inventory/suppliers";
import { type TenantDb, withTenant } from "../../src/tenancy/db";
import { saveSettings } from "../../src/tenancy/settings";
import { type ToolCall, call, connectClient } from "./mcp-client";
import { asOwner, uniqueId } from "./pg";
import { type TestPerson, seedPerson } from "./seed";

// A shop to test with: a company of its own, with a manager, a staff member and a small catalog, made through the
// server's own functions. Every test file makes its own, so no test depends on another one's numbers.

export interface Shop {
  orgId: string;
  name: string;
  manager: TestPerson;
  staff: TestPerson;
}

export interface ShopOptions {
  /** The company's name. */
  name?: string;
  /** Added to every name and note in the catalog, so that a test can tell whose data an answer holds. */
  mark?: string;
  /** The largest order that needs no approval. Without one, every order needs it. */
  approvalLimit?: string;
  /** False leaves the company empty. */
  filled?: boolean;
}

/**
 * The catalog of a filled shop. All numbers in the tests follow from this table:
 *
 * | Code  | Name                | Unit  | Reorder at | Fill up to | In stock | Usual supplier | Prices            |
 * | ----- | ------------------- | ----- | ---------- | ---------- | -------- | -------------- | ----------------- |
 * | RICE  | Basmati rice 25 kg  | bag   | 5          | 20         | 12       | 1              | 6500.00 / 6400.00 |
 * | SUGAR | Sugar               | kg    | 50         | 200        | 180.5    | 1              | 150.00            |
 * | SOAP  | Bath soap           | piece | 12         | 48         | 10 (low) | 2              | 85.00             |
 * | OIL   | Cooking oil 1 litre | tin   | 10         | 30         | 0 (out)  | 1              | 560.00            |
 * | TEA   | Tea 900 g           | pack  | none       | none       | 3        | none           | none              |
 *
 * Supplier 1 is Karim Traders (2 days, smallest order 5,000, paid within 7 days), supplier 2 is Sohail Wholesale, who
 * has no phone, no usual delivery time and no smallest order. The first price of a pair is supplier 1's.
 */
export async function fillCatalog(orgId: string, userId: string, mark = ""): Promise<void> {
  const person = { userId };
  await inCompany(orgId, async (db) => {
    await addSupplier(db, {
      name: `Karim Traders${mark}`,
      phone: "+923001234567",
      delivery_days: 2,
      minimum_order: "5000",
      payment_days: 7,
      note: `Closed on Fridays${mark}`,
    });
    await addSupplier(db, { name: `Sohail Wholesale${mark}` });
    const grocery = `Grocery${mark}`;
    const rice = `Rice and flour${mark}`;
    await addAll(db, userId, [
      { code: "RICE", name: `Basmati rice 25 kg${mark}`, unit: "bag", category: rice, other_names: [`chawal${mark}`], reorder_level: 5, target_level: 20, supplier: "1" },
      { code: "SUGAR", name: `Sugar${mark}`, unit: "kg", category: grocery, other_names: [`cheeni${mark}`], reorder_level: 50, target_level: 200, supplier: "1" },
      { code: "SOAP", name: `Bath soap${mark}`, unit: "piece", category: `Soap${mark}`, reorder_level: 12, target_level: 48, supplier: "2" },
      { code: "OIL", name: `Cooking oil 1 litre${mark}`, unit: "tin", category: grocery, reorder_level: 10, target_level: 30, supplier: "1" },
      { code: "TEA", name: `Tea 900 g${mark}`, unit: "pack", category: grocery },
    ]);
    await savePrices(db, 1, [
      { code: "RICE", unit_price: "6500" },
      { code: "SUGAR", unit_price: "150" },
      { code: "OIL", unit_price: "560" },
    ]);
    await savePrices(db, 2, [
      { code: "RICE", unit_price: "6400" },
      { code: "SOAP", unit_price: "85" },
    ]);
    // One after the other, so that their order in the history is always the same.
    for (const [code, quantity] of [["RICE", 12], ["SUGAR", 180.5], ["SOAP", 10], ["TEA", 3]] as const) {
      await recordOpening(db, person, [{ code, quantity }]);
    }
  });
}

/** Adds these products as the server does. One that it can't add fails the test. */
export async function addAll(db: TenantDb, userId: string, products: NewProduct[]): Promise<void> {
  for (const { problem } of await addProducts(db, { userId }, products)) {
    if (problem !== undefined) throw new Error(problem);
  }
}

/** A new company with a manager and a staff member, filled unless `filled` is false. */
export async function newShop(options: ShopOptions = {}): Promise<Shop> {
  const orgId = uniqueId("shop");
  const name = options.name ?? `Shop ${orgId}`;
  const manager = await personIn(orgId, "manager", { name: "Maria Manager", company: name });
  const staff = await personIn(orgId, "staff", { name: "Salman Staff", company: name });
  if (options.filled !== false) await fillCatalog(orgId, manager.identity.userId, options.mark);
  const limit = options.approvalLimit;
  if (limit !== undefined) await inCompany(orgId, (db) => saveSettings(db, { approval_limit: limit }));
  return { orgId, name, manager, staff };
}

/** A new person in `orgId`, with a token for it. The company is made if it doesn't exist. */
export function personIn(orgId: string, role: "staff" | "manager" = "staff", names: { name?: string; company?: string } = {}): Promise<TestPerson> {
  return seedPerson({ userId: uniqueId("person"), orgId, role, name: names.name, orgName: names.company });
}

/** Runs `work` in one transaction of this company, as the server does. */
export function inCompany<T>(orgId: string, work: (db: TenantDb) => Promise<T>): Promise<T> {
  return withTenant({ orgId, requestId: crypto.randomUUID() }, "write", work);
}

/** Calls tools as one person. */
export type Caller = (tool: string, args?: Record<string, unknown>) => Promise<ToolCall>;

const opened: Client[] = [];

/**
 * Connects a real MCP client for this person. `closeCallers` in an afterAll closes every one of them. It confirms what a
 * tool asks to confirm, as a person who agrees would; with `callOnce` as `how`, it sends only what the test says.
 */
export async function callerFor(person: Pick<TestPerson, "token">, how: typeof call = call): Promise<Caller> {
  const client = await connectClient("modern", { token: person.token });
  opened.push(client);
  return (tool, args = {}) => how(client, tool, args);
}

export async function closeCallers(): Promise<void> {
  for (const client of opened.splice(0)) await client.close().catch(() => {});
}

/** The answer's structured content, when the call succeeded. A refusal fails the test with the refusal's own words. */
export function data<T = Record<string, never>>(result: ToolCall): T {
  if (result.isError) throw new Error(`The call was refused: ${result.text}`);
  return result.structured as T;
}

/** The refusal's words, when the call was refused. An answer fails the test. */
export function refusal(result: ToolCall): string {
  if (!result.isError) throw new Error(`The call wasn't refused: ${result.text}`);
  return result.text;
}

/**
 * Records movements that happened `days` ago, as the owner: the server itself can't write another day's date. Each
 * quantity has its sign: below zero went out.
 */
export async function recordDaysAgo(
  orgId: string,
  userId: string,
  movements: { days: number; code: string; reason: string; quantity: number; note?: string }[],
): Promise<void> {
  await asOwner(async (owner) => {
    for (const { days, code, reason, quantity, note } of movements) {
      await owner.query(
        `INSERT INTO public.stock_movements (org_id, product_code, recorded_at, recorded_by, reason, quantity, note)
         VALUES ($1, $2, now() - make_interval(mins => $3::integer), $4, $5, $6, $7)`,
        [orgId, code, Math.round(days * 1440), userId, reason, quantity, note ?? null],
      );
    }
  });
}

/** How much of each product the company has, straight from the ledger. */
export async function ledger(orgId: string): Promise<Record<string, number>> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<{ code: string; on_hand: number }>(
      `SELECT product_code AS code, sum(quantity)::float8 AS on_hand FROM public.stock_movements
       WHERE org_id = $1 GROUP BY product_code ORDER BY product_code`,
      [orgId],
    );
    return Object.fromEntries(rows.map((row) => [row.code, row.on_hand]));
  });
}

/** How many rows of `table` belong to the company. The table's name is a constant in the tests, never input. */
export async function rowsOf(orgId: string, table: string): Promise<number> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<{ n: number }>(`SELECT count(*)::integer AS n FROM public.${table} WHERE org_id = $1`, [orgId]);
    return rows[0]!.n;
  });
}
