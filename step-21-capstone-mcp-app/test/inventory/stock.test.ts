import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addProduct } from "../../src/inventory/products";
import type { StockTable } from "../../src/screens/stock-table";
import type { ProductView } from "../../src/tools/product-view";
import { asOwner } from "../helpers/pg";
import { type Caller, type Shop, callerFor, closeCallers, data, inCompany, newShop, recordDaysAgo, refusal } from "../helpers/shop";

// What is in stock, what is low and what has run out: show_stock and get_product, against the catalog in
// test/helpers/shop.ts. The last part checks the numbers that follow from the history: how fast a product goes, and how
// many days are left.

let shop: Shop;
let staff: Caller;

beforeAll(async () => {
  shop = await newShop();
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

const codesOf = (table: StockTable) => table.rows.map((row) => row.code);

describe("show_stock", () => {
  it("lists what ran out first, then what is low, then the rest by name, with the counts", async () => {
    const result = await staff("show_stock");
    const table = data<StockTable>(result);
    expect(codesOf(table)).toEqual(["OIL", "SOAP", "RICE", "SUGAR", "TEA"]);
    expect(table).toMatchObject({ currency: "PKR", products: 5, low: 1, out: 1 });
    expect(table).not.toHaveProperty("next_cursor");
    expect(result.text.split("\n").slice(0, 3)).toEqual([
      "5 products: 1 out of stock, 1 low.",
      'OIL "Cooking oil 1 litre": 0 tins, out of stock (reorder at 10)',
      'SOAP "Bath soap": 10 pieces, low (reorder at 12)',
    ]);
  });

  it("works out what to order, and what the stock is worth, from the levels and the prices", async () => {
    const { rows } = data<StockTable>(await staff("show_stock"));
    const facts = rows.map(({ code, status, on_hand, to_order, value, usual_supplier }) => ({ code, status, on_hand, to_order, value, usual_supplier }));
    expect(facts).toEqual([
      { code: "OIL", status: "out", on_hand: 0, to_order: 30, value: "0.00", usual_supplier: "Karim Traders" },
      { code: "SOAP", status: "low", on_hand: 10, to_order: 38, value: "850.00", usual_supplier: "Sohail Wholesale" },
      { code: "RICE", status: "ok", on_hand: 12, to_order: 8, value: "78000.00", usual_supplier: "Karim Traders" },
      // 200 less 180.5 is 19.5, and nobody orders half of one: whole units.
      { code: "SUGAR", status: "ok", on_hand: 180.5, to_order: 20, value: "27075.00", usual_supplier: "Karim Traders" },
      { code: "TEA", status: "ok", on_hand: 3, to_order: null, value: null, usual_supplier: null },
    ]);
  });

  it.each([
    ["a word of the name", { search: "SOAP" }, ["SOAP"]],
    ["another name", { search: "chawal" }, ["RICE"]],
    ["the category", { search: "flour" }, ["RICE"]],
    ["two words that must both match", { search: "cooking grocery" }, ["OIL"]],
    ["two words of which one matches nothing", { search: "cooking soap" }, []],
    ["a percent sign, taken literally", { search: "%" }, []],
    ["an underscore, taken literally", { search: "_" }, []],
    ["a category, whatever its capitals", { category: "GROCERY" }, ["OIL", "SUGAR", "TEA"]],
    ["a supplier, with what they sell beside another one's", { supplier: "2" }, ["SOAP", "RICE"]],
    ["what is low, with what ran out", { level: "low" }, ["OIL", "SOAP"]],
    ["only what ran out", { level: "out" }, ["OIL"]],
  ])("finds products by %s", async (_, args, expected) => {
    expect(codesOf(data<StockTable>(await staff("show_stock", args)))).toEqual(expected);
  });

  it("counts every level of what was searched, whatever level is shown", async () => {
    const result = await staff("show_stock", { category: "Grocery", level: "low" });
    expect(data<StockTable>(result)).toMatchObject({ products: 3, low: 0, out: 1, query: { category: "Grocery", level: "low" } });
    expect((await staff("show_stock", { search: "basmati", level: "low" })).text).toBe("Nothing is low (1 product looked at).");
    expect((await staff("show_stock", { search: "ketchup" })).text).toContain("No product matches.");
  });

  it("refuses a supplier that isn't there, and names the close ones", async () => {
    expect(refusal(await staff("show_stock", { supplier: "Karim" }))).toBe(
      'No supplier here is called "Karim". Close ones: 1 "Karim Traders". Nothing was changed.',
    );
  });

  it("pages through names in any alphabet, with none twice and none missing", async () => {
    const big = await newShop({ filled: false });
    await asOwner((owner) =>
      owner.query(
        `INSERT INTO public.products (org_id, product_code, name, unit)
         SELECT $1, 'P-' || lpad(n::text, 4, '0'), CASE WHEN n % 2 = 0 THEN 'چاول ' ELSE 'Lentils ' END || n, 'bag' FROM generate_series(1, 60) AS n`,
        [big.orgId],
      ),
    );
    const person = await callerFor(big.staff);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (const size of [25, 25, 10]) {
      const table = data<StockTable>(await person("show_stock", cursor === undefined ? {} : { cursor }));
      expect(table.rows).toHaveLength(size);
      seen.push(...codesOf(table));
      cursor = table.next_cursor;
    }
    expect(cursor).toBeUndefined();
    expect(new Set(seen).size).toBe(60);
  });

  it("refuses a page marker that it didn't write", async () => {
    for (const cursor of ["not a marker", btoa('["0","x"]'), btoa(`[0,"x","y'; DROP TABLE products; --"]`)]) {
      expect(refusal(await staff("show_stock", { cursor })), cursor).toBe(
        "That page marker isn't valid. Call again without a cursor to start from the first page.",
      );
    }
  });
});

describe("get_product", () => {
  it("shows the levels, the other names and every supplier's price, the lowest first", async () => {
    const result = await staff("get_product", { product: "Chawal" });
    const product = data<ProductView>(result);
    expect(product).toMatchObject({
      code: "RICE",
      category: "Rice and flour",
      other_names: ["chawal"],
      reorder_level: 5,
      target_level: 20,
      usual_supplier: { number: 1, name: "Karim Traders" },
      currency: "PKR",
    });
    expect(product.prices.map((price) => [price.supplier.number, price.unit_price])).toEqual([
      [2, "6400.00"],
      [1, "6500.00"],
    ]);
    expect(result.text).toContain('RICE "Basmati rice 25 kg": 12 bags');
    expect(result.text).toContain('Also called "chawal".');
    expect(result.text).toContain('Usually bought from "Karim Traders".');
  });

  it("refuses an unknown product, and names the ones with the same words", async () => {
    expect(refusal(await staff("get_product", { product: "rice 5 kg" }))).toContain('Close ones: RICE "Basmati rice 25 kg"');
    expect(refusal(await staff("get_product", { product: "ketchup" }))).toBe(
      'No product here is called "ketchup". Look for it with show_stock and a search word.',
    );
  });
});

describe("how fast a product goes", () => {
  it("counts what was sold, used or found missing in 28 days, and works out the days that are left", async () => {
    const paced = await newShop({ filled: false });
    await inCompany(paced.orgId, async (db) => {
      for (const code of ["PACE", "OLD", "NEW"]) await addProduct(db, { code, name: `Product ${code}`, unit: "pack" });
    });
    await recordDaysAgo(paced.orgId, paced.staff.identity.userId, [
      // 14 days of history: 20 and 10 sold, 2 brought back and 4 missing make 32. What a count found extra isn't taken
      // off, and what was damaged wasn't sold.
      { days: 14, code: "PACE", reason: "opening", quantity: 100 },
      { days: 10, code: "PACE", reason: "sold", quantity: -20 },
      { days: 3, code: "PACE", reason: "sold", quantity: -10 },
      { days: 3, code: "PACE", reason: "returned_by_customer", quantity: 2 },
      { days: 2, code: "PACE", reason: "count", quantity: -4 },
      { days: 1, code: "PACE", reason: "count", quantity: 3 },
      { days: 1, code: "PACE", reason: "damaged", quantity: -5 },
      // Only the last 28 days count: 14 of them.
      { days: 40, code: "OLD", reason: "opening", quantity: 100 },
      { days: 35, code: "OLD", reason: "sold", quantity: -50 },
      { days: 5, code: "OLD", reason: "sold", quantity: -14 },
      // Three days say too little.
      { days: 3, code: "NEW", reason: "opening", quantity: 10 },
      { days: 1, code: "NEW", reason: "sold", quantity: -5 },
    ]);
    const person = await callerFor(paced.staff);
    const { rows } = data<StockTable>(await person("show_stock"));
    const facts = Object.fromEntries(rows.map((row) => [row.code, [row.on_hand, row.use_per_day, row.days_left]]));
    expect(facts).toEqual({ PACE: [66, 2.286, 28], OLD: [36, 0.5, 72], NEW: [5, null, null] });
    expect((await person("show_stock", { search: "old" })).text).toContain("36 packs, about 72 days left");
  });
});
