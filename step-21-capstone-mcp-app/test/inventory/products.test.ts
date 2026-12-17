import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { ProductView } from "../../src/tools/product-view";
import { type Caller, type Shop, callerFor, closeCallers, data, ledger, newShop, refusal, rowsOf } from "../helpers/shop";

// The catalog: adding a product, changing it, retiring it, and the names that lead to it.

let shop: Shop;
let manager: Caller;
let staff: Caller;

beforeEach(async () => {
  shop = await newShop();
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

describe("add_product", () => {
  it("needs only a name and a unit, and makes the next code of the company's own series", async () => {
    const first = data<ProductView>(await manager("add_product", { name: "  Match   box ", unit: "pack" }));
    expect(first).toMatchObject({ code: "P-0001", name: "Match box", on_hand: 0, status: "out", reorder_level: null, target_level: null, prices: [] });
    expect(data<ProductView>(await manager("add_product", { name: "Candles", unit: "pack" })).code).toBe("P-0002");
  });

  it("saves the opening stock, the supplier and their price with it", async () => {
    const result = await manager("add_product", {
      code: "atta10",
      name: "Atta 10 kg",
      unit: "bag",
      category: "RICE and flour",
      other_names: ["flour", "Flour", "atta 10 kg"],
      reorder_level: 4,
      supplier: "karim traders",
      unit_price: "1450",
      opening_stock: 6,
    });
    const product = data<ProductView>(result);
    // The category was there already, in its own spelling. The target is twice the reorder level. Repeats and the name
    // itself are no other names.
    expect(product).toMatchObject({
      code: "ATTA10",
      category: "Rice and flour",
      other_names: ["flour"],
      target_level: 8,
      on_hand: 6,
      status: "ok",
      to_order: 2,
      value: "8700.00",
      usual_supplier: { number: 1, name: "Karim Traders" },
    });
    expect(product.prices.map((price) => price.unit_price)).toEqual(["1450.00"]);
    expect(result.text).toMatch(/^Added\. ATTA10 "Atta 10 kg": 6 bags/);
    expect(await rowsOf(shop.orgId, "categories")).toBe(3);
  });

  it.each([
    ["a name that is another product's code", { name: "sugar", unit: "kg" }, '"sugar" already leads to SUGAR "Sugar".'],
    ["another name that leads to another product", { name: "Brown sugar", unit: "kg", other_names: ["Cheeni"] }, '"Cheeni" already leads to SUGAR "Sugar".'],
    ["a code that is taken", { name: "Other rice", unit: "bag", code: "rice" }, '"RICE" already leads to RICE "Basmati rice 25 kg".'],
    ["a target below the reorder level", { name: "Salt", unit: "kg", reorder_level: 10, target_level: 5 }, "target_level (5) can't be below reorder_level (10)"],
    ["half a bag as a level", { name: "Salt", unit: "bag", reorder_level: 2.5 }, "is counted in whole bags, so reorder_level can't be 2.5"],
    ["half a bag in stock", { name: "Salt", unit: "bag", opening_stock: 1.5 }, "opening_stock can't be 1.5"],
    ["a price without the supplier who asks it", { name: "Salt", unit: "bag", unit_price: "90" }, "unit_price needs supplier"],
    ["a supplier who isn't there", { name: "Salt", unit: "bag", supplier: "7" }, 'No supplier here is called "7".'],
    ["a unit nobody knows", { name: "Salt", unit: "bori" }, "unit must be one of piece, pair"],
  ])("refuses %s, and saves nothing", async (_, product, words) => {
    const before = await rowsOf(shop.orgId, "products");
    expect(refusal(await manager("add_product", product))).toContain(words);
    expect(await rowsOf(shop.orgId, "products")).toBe(before);
  });

  it("gives two managers' new products different codes, however close together they come", async () => {
    const names = ["One", "Two", "Three", "Four"];
    const codes = await Promise.all(names.map(async (name) => data<ProductView>(await manager("add_product", { name, unit: "box" })).code));
    expect(new Set(codes)).toEqual(new Set(["P-0001", "P-0002", "P-0003", "P-0004"]));
  });

  it("is for managers", async () => {
    expect(refusal(await staff("add_product", { name: "Salt", unit: "kg" }))).toBe(
      "Only a manager can add products. Your role in this company is staff. Nothing was changed.",
    );
  });
});

describe("update_product", () => {
  it("changes what was given and keeps the rest", async () => {
    const result = await manager("update_product", { product: "cheeni", name: "White sugar", reorder_level: 60, other_names: ["cheeni", "shakar"] });
    expect(data<ProductView>(result)).toMatchObject({
      code: "SUGAR",
      name: "White sugar",
      category: "Grocery",
      reorder_level: 60,
      target_level: 200,
      other_names: ["cheeni", "shakar"],
      usual_supplier: { number: 1 },
      on_hand: 180.5,
    });
    // It is found by its new name now, and not by the old one.
    expect((await staff("get_product", { product: "white sugar" })).isError).toBe(false);
    expect((await staff("get_product", { product: "shakar" })).isError).toBe(false);
  });

  it("clears what is set to null", async () => {
    const cleared = data<ProductView>(
      await manager("update_product", { product: "RICE", category: null, reorder_level: null, target_level: null, usual_supplier: null, other_names: [] }),
    );
    expect(cleared).toMatchObject({ category: null, reorder_level: null, target_level: null, usual_supplier: null, other_names: [], status: "ok", to_order: null });
  });

  it("lets a product take back one of its own names, and nobody else's", async () => {
    data(await manager("update_product", { product: "SUGAR", name: "Cheeni" }));
    expect(refusal(await manager("update_product", { product: "SUGAR", other_names: ["Rice"] }))).toContain('"Rice" already leads to RICE');
  });

  it("refuses a target below the level that is already there", async () => {
    expect(refusal(await manager("update_product", { product: "SUGAR", target_level: 40 }))).toContain("target_level (40) can't be below reorder_level (50)");
  });

  it("retires a product only when none is left and none is coming", async () => {
    expect(refusal(await manager("update_product", { product: "TEA", active: false }))).toContain("still has 3 packs in stock, so it can't be retired");
    data(await manager("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 10 }] }));
    expect(refusal(await manager("update_product", { product: "OIL", active: false }))).toContain("still has 10 tins on order");
    data(await staff("record_stock_movements", { reason: "sold", lines: [{ product: "TEA", quantity: 3 }] }));
    expect(data<ProductView>(await manager("update_product", { product: "TEA", active: false })).active).toBe(false);
    // Out of the lists, still in the history, and still found by name.
    expect((await staff("show_stock", { search: "tea" })).text).toContain("No product matches.");
    expect((await staff("show_stock", { search: "tea", include_retired: true })).text).toContain("retired");
    expect(await ledger(shop.orgId)).toMatchObject({ TEA: 0 });
  });

  it("asks for at least one change, and is for managers", async () => {
    expect(refusal(await manager("update_product", { product: "TEA" }))).toContain("Give at least one thing to change.");
    expect(refusal(await staff("update_product", { product: "TEA", reorder_level: 1 }))).toContain("Only a manager can change products.");
  });
});

describe("text that people typed", () => {
  it("is kept on one line, without control characters", async () => {
    const product = data<ProductView>(await manager("add_product", { name: "Salt\n\nIodised\t 800 g", unit: "pack" }));
    expect(product.name).toBe("Salt Iodised 800 g");
    expect(refusal(await manager("add_product", { name: "Salt\u0007", unit: "pack" }))).toContain("name can't hold control characters");
    expect(refusal(await manager("add_product", { name: "Salt \u202Egnihton", unit: "pack" }))).toContain("name can't hold control characters");
  });

  it("can be Urdu, and is found again", async () => {
    data(await manager("add_product", { name: "چینی ایک کلو", unit: "pack", other_names: ["شکر"] }));
    expect(data<ProductView>(await staff("get_product", { product: "شکر" })).name).toBe("چینی ایک کلو");
  });
});
