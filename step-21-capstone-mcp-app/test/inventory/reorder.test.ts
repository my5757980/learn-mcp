import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addSupplier } from "../../src/inventory/suppliers";
import type { ReorderForm } from "../../src/screens/reorder-form";
import { type Caller, type Shop, addAll, callerFor, closeCallers, data, inCompany, newShop, refusal, rowsOf } from "../helpers/shop";

// What to order, and from whom: open_reorder_form, against the catalog in test/helpers/shop.ts. Only the oil (out) and
// the soap (low) need an order there.

let shop: Shop;
let manager: Caller;
let staff: Caller;

beforeEach(async () => {
  shop = await newShop({ approvalLimit: "20000" });
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

/** The form in short: each supplier's products, with the suggested quantity and the saved price. */
const suggested = (form: ReorderForm) =>
  Object.fromEntries(form.groups.map(({ supplier, lines }) => [supplier.name, lines.map((line) => [line.code, line.suggested, line.unit_price])]));

describe("open_reorder_form", () => {
  it("has what ran out or is low, by supplier, up to its target and at the saved price", async () => {
    const result = await staff("open_reorder_form");
    const form = data<ReorderForm>(result);
    expect(form).toMatchObject({ currency: "PKR", approval_limit: "20000.00", without_supplier: [], more: false });
    const nothingYet = { on_order: 0, days_left: null };
    expect(form.groups).toEqual([
      {
        supplier: { number: 1, name: "Karim Traders", minimum_order: "5000.00", delivery_days: 2 },
        lines: [
          { code: "OIL", name: "Cooking oil 1 litre", unit: "tin", status: "out", on_hand: 0, reorder_level: 10, target_level: 30, suggested: 30, unit_price: "560.00", ...nothingYet },
        ],
      },
      {
        supplier: { number: 2, name: "Sohail Wholesale", minimum_order: "0.00", delivery_days: null },
        lines: [
          { code: "SOAP", name: "Bath soap", unit: "piece", status: "low", on_hand: 10, reorder_level: 12, target_level: 48, suggested: 38, unit_price: "85.00", ...nothingYet },
        ],
      },
    ]);
    // A client that shows no form gets the same in words, and how to go on without one.
    expect(result.text.split("\n")).toEqual([
      'From 1 "Karim Traders" (1 product, about 16,800.00 PKR, smallest order 5,000.00 PKR):',
      'OIL "Cooking oil 1 litre": 0 tins left (out of stock), order 30 tins, at 560.00 PKR',
      'From 2 "Sohail Wholesale" (1 product, about 3,230.00 PKR):',
      'SOAP "Bath soap": 10 pieces left (low), order 38 pieces, at 85.00 PKR',
      "A purchase order above 20,000.00 PKR waits for a manager's approval.",
      "Without the form: agree the quantities with the person, then call create_purchase_order once for each supplier.",
    ]);
    // It only opens a form: nothing is ordered yet.
    expect(await rowsOf(shop.orgId, "purchase_orders")).toBe(0);
  });

  it("takes off what is on its way, so that nothing is ordered twice", async () => {
    data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 20 }] }));
    const some = await staff("open_reorder_form", { supplier: "Karim Traders" });
    expect(suggested(data(some))).toEqual({ "Karim Traders": [["OIL", 10, "560.00"]] });
    expect(some.text).toContain('OIL "Cooking oil 1 litre": 0 tins left (out of stock), 20 on its way, order 10 tins, at 560.00 PKR');

    data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 10 }] }));
    data(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    const none = await staff("open_reorder_form");
    expect(data<ReorderForm>(none)).toMatchObject({ groups: [], without_supplier: [], more: false });
    expect(none.text).toBe("Nothing needs an order: nothing is low that isn't on its way already.");
  });

  it("takes exactly the products asked for, low or not, and says which ones nobody is saved for", async () => {
    const result = await staff("open_reorder_form", { products: ["chawal", "TEA"] });
    const form = data<ReorderForm>(result);
    expect(suggested(form)).toEqual({ "Karim Traders": [["RICE", 8, "6500.00"]] });
    expect(form.without_supplier).toMatchObject([{ code: "TEA", suggested: null, unit_price: null }]);
    expect(result.text).toContain(
      "No supplier is saved for these, so a manager sets one with update_product or set_supplier_prices first:\n" +
        'TEA "Tea 900 g": 3 packs left (in stock), no target, so ask how much, no saved price',
    );
  });

  it("keeps to one supplier, at that supplier's own price", async () => {
    const only = async (args: Record<string, unknown>) => suggested(data(await staff("open_reorder_form", { supplier: "2", ...args })));
    expect(await only({})).toEqual({ "Sohail Wholesale": [["SOAP", 38, "85.00"]] });
    // The rice usually comes from the other one, for 6,500.00.
    expect(await only({ products: ["RICE"] })).toEqual({ "Sohail Wholesale": [["RICE", 8, "6400.00"]] });
    // This one never sold them sugar. It is on the form all the same, and the person types the price.
    const sugar = await staff("open_reorder_form", { supplier: "2", products: ["SUGAR"] });
    expect(suggested(data(sugar))).toEqual({ "Sohail Wholesale": [["SUGAR", 20, null]] });
    expect(sugar.text).toContain('From 2 "Sohail Wholesale" (1 product):\nSUGAR "Sugar": 180.5 kg left (in stock), order 20 kg, no saved price');
  });

  it("goes to the lowest saved price when no supplier is the usual one, and never to a retired supplier", async () => {
    const rice = async () => suggested(data(await staff("open_reorder_form", { products: ["RICE"] })));
    data(await manager("update_product", { product: "RICE", usual_supplier: null }));
    expect(await rice()).toEqual({ "Sohail Wholesale": [["RICE", 8, "6400.00"]] });

    data(await manager("update_supplier", { supplier: "2", active: false }));
    expect(await rice()).toEqual({ "Karim Traders": [["RICE", 8, "6500.00"]] });
    // Nobody else sells them the soap.
    const form = data<ReorderForm>(await staff("open_reorder_form"));
    expect(form.without_supplier.map((line) => line.code)).toEqual(["SOAP"]);
    expect(refusal(await staff("open_reorder_form", { supplier: "2" }))).toContain("Sohail Wholesale");
  });

  it("refuses a supplier and a product that the company doesn't have", async () => {
    expect(refusal(await staff("open_reorder_form", { supplier: "Nobody & Sons" }))).toContain('No supplier here is called "Nobody & Sons".');
    expect(refusal(await staff("open_reorder_form", { products: ["RICE", "ketchup"] }))).toContain('No product here is called "ketchup".');
  });

  it("stops at the 60 most urgent products, and says that there are more", async () => {
    const big = await newShop({ filled: false });
    await inCompany(big.orgId, async (db) => {
      await addSupplier(db, { name: "Karim Traders" });
      const many = Array.from({ length: 61 }, (_, index) => ({ name: `Product ${index + 1}`, unit: "piece" as const, reorder_level: 1, target_level: 10, supplier: "1" }));
      await addAll(db, big.manager.identity.userId, many);
    });
    const result = await (await callerFor(big.staff))("open_reorder_form");
    const form = data<ReorderForm>(result);
    expect(form.groups.map((group) => group.lines.length)).toEqual([60]);
    expect(form.more).toBe(true);
    expect(result.text).toContain("More products need an order: these are the most urgent ones.");
  });
});
