import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { recordOpening } from "../../src/inventory/movements";
import { dayAfter } from "../../src/inventory/orders";
import { addProduct } from "../../src/inventory/products";
import { addSupplier, savePrices } from "../../src/inventory/suppliers";
import type { Dashboard, DashboardPart } from "../../src/screens/dashboard";
import { PART_NAMES, type PartName } from "../../src/shared/dashboard-parts";
import { watchLogs } from "../helpers/logs";
import { type Caller, type Shop, callerFor, closeCallers, data, inCompany, newShop, recordDaysAgo, refusal } from "../helpers/shop";

// The dashboard: each part's numbers, worked out by hand from the catalog in test/helpers/shop.ts and from what each
// test records. Amounts are at the saved purchase prices: the usual supplier's, or else the lowest.

afterAll(closeCallers);

/** Opens one part. */
async function partOf(caller: Caller, name: PartName, days?: number): Promise<DashboardPart> {
  const { parts } = data<Dashboard>(await caller("show_inventory_dashboard", { parts: [name], ...(days === undefined ? {} : { days }) }));
  expect(parts.map((part) => part.part)).toEqual([name]);
  return parts[0]!;
}

/** A table's cells, row by row. */
function cellsOf(part: DashboardPart): string[][] {
  if (part.shape !== "table") throw new Error(`${part.part} isn't a table`);
  return part.rows.map((row) => row.cells);
}

/** The bars in short: the label, the value and the note. */
function barsOf(part: DashboardPart): (string | undefined)[][] {
  if (part.shape !== "bars") throw new Error(`${part.part} isn't made of bars`);
  return part.bars.map((bar) => (bar.note === undefined ? [bar.label, bar.value] : [bar.label, bar.value, bar.note]));
}

describe("what the stock and the orders are right now", () => {
  let shop: Shop;
  let manager: Caller;
  let staff: Caller;
  beforeEach(async () => {
    shop = await newShop({ approvalLimit: "20000" });
    manager = await callerFor(shop.manager);
    staff = await callerFor(shop.staff);
  });

  const figures = (part: DashboardPart) => {
    if (part.shape !== "figures") throw new Error(`${part.part} isn't made of figures`);
    return Object.fromEntries(part.figures.map(({ label, value, note, tone }) => [label, note === undefined ? [value, tone] : [value, tone, note]]));
  };

  it("has the key figures, and marks the ones that need somebody", async () => {
    // Rice 78,000, sugar 27,075 and soap 850. The tea has no price, and there is no oil.
    expect(figures(await partOf(staff, "key_figures"))).toEqual({
      Products: ["5", "plain"],
      "Out of stock": ["1", "bad"],
      Low: ["1", "warning"],
      "Stock worth": ["105,925.00 PKR", "plain", "Without 1 product that has no price"],
      "Open orders": ["0", "plain", "0.00 PKR"],
      "Waiting for approval": ["0", "plain"],
      "Late orders": ["0", "plain"],
    });
  });

  it("counts the open orders: the waiting ones, the late ones, and what they come to", async () => {
    const order = async (supplier: string, product: string, quantity: number) =>
      data<{ number: number }>(await staff("create_purchase_order", { supplier, lines: [{ product, quantity }] })).number;
    // 16,800.00 is within the limit, 65,000.00 waits, 3,230.00 is on its way and late, and the last one is cancelled.
    const oil = await order("1", "OIL", 30);
    const rice = await order("1", "RICE", 10);
    const soap = await order("2", "SOAP", 38);
    data(await staff("mark_order_sent", { order_number: soap, expected_on: dayAfter(-1) }));
    const cancelled = await order("2", "SOAP", 1);
    data(await manager("cancel_purchase_order", { order_number: cancelled, reason: "Too few" }));

    expect(figures(await partOf(staff, "key_figures"))).toMatchObject({
      "Open orders": ["3", "plain", "85,030.00 PKR"],
      "Waiting for approval": ["1", "warning"],
      "Late orders": ["1", "bad"],
    });

    const part = await partOf(staff, "open_orders");
    expect(part).toMatchObject({ title: "Open purchase orders", about: "Right now, late ones first" });
    expect(cellsOf(part)).toEqual([
      [String(soap), "Sohail Wholesale", "sent, waiting for the goods", "3,230.00 PKR", `${dayAfter(-1)}, late`],
      [String(rice), "Karim Traders", "waiting for approval", "65,000.00 PKR", "no day yet"],
      [String(oil), "Karim Traders", "approved, not sent yet", "16,800.00 PKR", "no day yet"],
    ]);
    expect(part.shape === "table" && part.rows.map((row) => row.tone)).toEqual(["bad", "warning", "plain"]);
  });

  it("lists what ran out or is low, with what is coming and how long the rest will last", async () => {
    // Two pieces of soap a day for ten days, and ten left.
    await recordDaysAgo(shop.orgId, shop.staff.identity.userId, [
      { days: 10, code: "SOAP", reason: "bought", quantity: 20 },
      { days: 5, code: "SOAP", reason: "sold", quantity: -20 },
    ]);
    data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 25 }] }));
    const part = await partOf(staff, "low_stock");
    expect(part).toMatchObject({ title: "Low or out of stock", about: "Right now" });
    expect(cellsOf(part)).toEqual([
      ["Cooking oil 1 litre", "0 tins", "25", "0", "out of stock"],
      ["Bath soap", "10 pieces", "none", "5", "low"],
    ]);
  });

  it("says how much money is in each category, the largest first", async () => {
    expect(barsOf(await partOf(staff, "stock_value_by_category"))).toEqual([
      ["Rice and flour", "78,000.00 PKR"],
      ["Grocery", "27,075.00 PKR"],
      ["Soap", "850.00 PKR"],
    ]);
  });
});

describe("a company with more than fits", () => {
  it("adds the small categories up in one bar, and says how many products are low", async () => {
    const shop = await newShop({ filled: false });
    await inCompany(shop.orgId, async (db) => {
      await addSupplier(db, { name: "Karim Traders" });
      // Ten categories worth 1 to 10 rupees, and one product of each with one left, which is low.
      for (let n = 1; n <= 10; n++) await addProduct(db, { code: `P${n}`, name: `Product ${n}`, unit: "piece", category: `Category ${n}`, reorder_level: 5 });
      await savePrices(db, 1, Array.from({ length: 10 }, (_, index) => ({ code: `P${index + 1}`, unit_price: String(index + 1) })));
      for (let n = 1; n <= 10; n++) await recordOpening(db, { userId: shop.manager.identity.userId }, `P${n}`, 1);
      // Without a category, a price or any stock.
      await addProduct(db, { code: "P11", name: "Product 11", unit: "piece", reorder_level: 5 });
    });
    const staff = await callerFor(shop.staff);
    const bars = barsOf(await partOf(staff, "stock_value_by_category"));
    expect(bars).toHaveLength(8);
    expect(bars[0]).toEqual(["Category 10", "10.00 PKR"]);
    // Categories 1, 2 and 3.
    expect(bars[7]).toEqual(["3 others", "6.00 PKR"]);

    const low = await partOf(staff, "low_stock");
    expect(low.about).toBe("The 10 most urgent of 11");
    expect(cellsOf(low)).toHaveLength(10);
  });
});

describe("what happened in a period", () => {
  let shop: Shop;
  let staff: Caller;
  beforeAll(async () => {
    shop = await newShop({ approvalLimit: "100000" });
    staff = await callerFor(shop.staff);
    await recordDaysAgo(shop.orgId, shop.staff.identity.userId, [
      { days: 40, code: "RICE", reason: "bought", quantity: 2 },
      { days: 40, code: "SUGAR", reason: "bought", quantity: 60 },
      { days: 35, code: "SUGAR", reason: "sold", quantity: -10 },
      { days: 10, code: "SUGAR", reason: "sold", quantity: -30 },
      { days: 3, code: "SUGAR", reason: "sold", quantity: -20 },
      { days: 2, code: "SUGAR", reason: "returned_by_customer", quantity: 5 },
      // A count that found one bag less: it went out, and nobody wrote it down.
      { days: 5, code: "RICE", reason: "count", quantity: -1 },
      { days: 6, code: "TEA", reason: "bought", quantity: 2 },
      { days: 1, code: "TEA", reason: "used", quantity: -2 },
      // Broken and stolen goods didn't move: nobody bought them.
      { days: 4, code: "SOAP", reason: "bought", quantity: 3 },
      { days: 4, code: "SOAP", reason: "damaged", quantity: -2 },
      { days: 3, code: "SOAP", reason: "lost", quantity: -1 },
      { days: 20, code: "RICE", reason: "damaged", quantity: -1 },
      { days: 1, code: "TEA", reason: "bought", quantity: 1 },
      { days: 1, code: "TEA", reason: "lost", quantity: -1 },
    ]);
  });

  it("shows what moved most by its cost, less what customers brought back", async () => {
    const month = await partOf(staff, "fast_movers");
    expect(month).toMatchObject({ title: "What moves most", about: "The last 28 days, by what it cost. Sold, used, and missing in a count" });
    expect(barsOf(month)).toEqual([
      ["Sugar", "6,750.00 PKR", "45 kg"],
      ["Basmati rice 25 kg", "6,500.00 PKR", "1 bag"],
      ["Tea 900 g", "no saved price", "2 packs"],
    ]);
    // In a week, 20 kg of sugar went out and 5 came back.
    expect(barsOf(await partOf(staff, "fast_movers", 7))).toEqual([
      ["Basmati rice 25 kg", "6,500.00 PKR", "1 bag"],
      ["Sugar", "2,250.00 PKR", "15 kg"],
      ["Tea 900 g", "no saved price", "2 packs"],
    ]);
  });

  it("shows what stands still, with the money in it and the day it last went out", async () => {
    const other = await newShop();
    await recordDaysAgo(other.orgId, other.staff.identity.userId, [
      { days: 40, code: "RICE", reason: "bought", quantity: 2 },
      { days: 40, code: "SUGAR", reason: "bought", quantity: 10 },
      { days: 35, code: "SUGAR", reason: "sold", quantity: -10 },
      { days: 40, code: "SOAP", reason: "bought", quantity: 1 },
      { days: 3, code: "SOAP", reason: "sold", quantity: -1 },
    ]);
    const caller = await callerFor(other.staff);
    const part = await partOf(caller, "slow_movers");
    expect(part).toMatchObject({ title: "In stock, not moving", about: "Nothing sold or used in 28 days" });
    // The soap was sold this week, and the tea came in today.
    expect(cellsOf(part)).toEqual([
      ["Basmati rice 25 kg", "14 bags", "91,000.00 PKR", "never"],
      ["Sugar", "180.5 kg", "27,075.00 PKR", dayAfter(-35)],
    ]);
    const longer = await partOf(caller, "slow_movers", 60);
    expect(cellsOf(longer)).toEqual([]);
    expect(longer.shape === "table" && longer.empty).toBe("Everything in stock has moved, or hasn't been here that long.");
  });

  it("shows what came in from each supplier against an order, at the prices agreed", async () => {
    const order = async (supplier: string, product: string, quantity: number) => {
      const { number } = data<{ number: number }>(await staff("create_purchase_order", { supplier, lines: [{ product, quantity }] }));
      return number;
    };
    const oil = await order("1", "OIL", 10);
    const soap = await order("2", "SOAP", 20);
    data(await staff("receive_delivery", { order_number: oil, delivery_number: 1 }));
    // 15 of the 20 came. The sugar and the soap that were bought without an order have no supplier, and aren't in it.
    data(await staff("receive_delivery", { order_number: soap, delivery_number: 1, lines: [{ product: "SOAP", quantity: 15 }] }));
    const part = await partOf(staff, "spend_by_supplier", 90);
    expect(part).toMatchObject({ title: "Goods received, by supplier", about: "The last 90 days, at the prices agreed. What was bought without an order isn't in it" });
    expect(barsOf(part)).toEqual([
      ["Karim Traders", "5,600.00 PKR"],
      ["Sohail Wholesale", "1,275.00 PKR"],
    ]);
  });

  it("shows what was damaged or lost, and what that cost", async () => {
    const part = await partOf(staff, "losses");
    expect(part).toMatchObject({ title: "Damaged or lost", about: "The last 28 days, as it was recorded" });
    expect(cellsOf(part)).toEqual([
      ["Basmati rice 25 kg", "1 bag", "none", "6,500.00 PKR"],
      ["Bath soap", "2 pieces", "1 piece", "255.00 PKR"],
      ["Tea 900 g", "none", "1 pack", "no price"],
    ]);
    // The rice was damaged 20 days ago.
    expect(cellsOf(await partOf(staff, "losses", 14)).map(([name]) => name)).toEqual(["Bath soap", "Tea 900 g"]);
  });
});

describe("show_inventory_dashboard", () => {
  let staff: Caller;
  let shop: Shop;
  beforeAll(async () => {
    shop = await newShop({ filled: false });
    staff = await callerFor(shop.staff);
  });

  it("shows the parts in the order asked for, and says when there is nothing in one", async () => {
    const result = await staff("show_inventory_dashboard", { parts: ["losses", "low_stock", "fast_movers"], days: 14 });
    expect(data<Dashboard>(result)).toMatchObject({ currency: "PKR", days: 14, parts: [{ part: "losses" }, { part: "low_stock" }, { part: "fast_movers" }] });
    expect(result.text).toBe(
      [
        "Damaged or lost. The last 14 days, as it was recorded. Nothing was recorded as damaged or lost in this period.",
        "Low or out of stock. Right now. Nothing is low or out of stock.",
        "What moves most. The last 14 days, by what it cost. Sold, used, and missing in a count. Nothing that was sold or used is recorded in this period.",
      ].join("\n\n"),
    );
    const rest = await staff("show_inventory_dashboard", { parts: PART_NAMES.filter((name) => !["losses", "low_stock", "fast_movers"].includes(name)) });
    expect(data<Dashboard>(rest).days).toBe(28);
    for (const empty of [
      "No purchase order is open.",
      "Nothing in stock has a saved price.",
      "Everything in stock has moved, or hasn't been here that long.",
      "No goods came in against an order in this period.",
    ]) {
      expect(rest.text).toContain(empty);
    }
    expect(rest.text).toContain("Key figures. Right now.\nProducts: 0\n");
  });

  it("says the same in words, with the names quoted and the columns named", async () => {
    const full = await callerFor((await newShop()).staff);
    const result = await full("show_inventory_dashboard", { parts: ["low_stock", "stock_value_by_category"] });
    expect(result.text).toBe(
      [
        "Low or out of stock. Right now. Columns: Product | In stock | On order | Days left | Level",
        '"Cooking oil 1 litre" | 0 tins | none | 0 | "out of stock"',
        '"Bath soap" | 10 pieces | none | not known | "low"',
        "",
        "Stock worth, by category. Right now, at the saved purchase prices. Products without a price are left out.",
        '"Rice and flour": 78,000.00 PKR',
        '"Grocery": 27,075.00 PKR',
        '"Soap": 850.00 PKR',
      ].join("\n"),
    );
  });

  it("writes down which parts the model chose, and nothing of the company's data", async () => {
    const logs = watchLogs();
    try {
      data(await staff("show_inventory_dashboard", { parts: ["key_figures", "losses"], days: 30 }));
    } finally {
      logs.restore();
    }
    const shown = logs.lines().filter((line) => line.event === "dashboard.shown");
    expect(shown).toEqual([{ org: shop.orgId, request: expect.any(String), event: "dashboard.shown", parts: ["key_figures", "losses"], days: 30 }]);
  });

  it.each([
    ["no part", { parts: [] }, "parts must name 1 to 6 of: key_figures, low_stock, open_orders"],
    ["more parts than a screen can hold", { parts: PART_NAMES.slice(0, 7) }, "parts must name 1 to 6 of"],
    ["a part that doesn't exist", { parts: ["profit"] }, "parts must name 1 to 6 of"],
    ["a part named twice", { parts: ["losses", "losses"] }, "Name each part only once."],
    ["fewer days than a week", { parts: ["losses"], days: 6 }, "days must be a whole number from 7 to 180"],
    ["more days than half a year", { parts: ["losses"], days: 181 }, "days must be a whole number from 7 to 180"],
    ["half a day", { parts: ["losses"], days: 7.5 }, "days must be a whole number from 7 to 180"],
  ])("refuses %s", async (_what, args, words) => {
    expect(refusal(await staff("show_inventory_dashboard", args))).toContain(words);
  });
});
