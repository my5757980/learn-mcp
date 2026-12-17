import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { OrderCard } from "../../src/screens/order-card";
import { asOwner } from "../helpers/pg";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, refusal } from "../helpers/shop";

// Who the company buys from: adding and changing them, what they charge, and what is open with them.

interface Supplier {
  number: number;
  name: string;
  phone: string | null;
  delivery_days: number | null;
  minimum_order: string;
  payment_days: number;
  note: string | null;
  active: boolean;
  currency: string;
}

interface Prices {
  prices: { code: string; before: string | null; after: string | null }[];
}

let shop: Shop;
let manager: Caller;
let staff: Caller;

beforeEach(async () => {
  shop = await newShop();
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

describe("add_supplier", () => {
  it("gives the next number, and tidies the phone and the note", async () => {
    const result = await manager("add_supplier", {
      name: "Bilal Brothers",
      phone: "+92 (300) 765-4321",
      delivery_days: 1,
      minimum_order: "10000",
      payment_days: 15,
      note: "Ask for\nBilal himself",
    });
    expect(data<Supplier>(result)).toEqual({
      number: 3,
      name: "Bilal Brothers",
      phone: "+923007654321",
      delivery_days: 1,
      minimum_order: "10000.00",
      payment_days: 15,
      note: "Ask for Bilal himself",
      active: true,
      currency: "PKR",
    });
    expect(result.text).toBe(
      'Added. 3 "Bilal Brothers": +923007654321, delivers in 1 day, smallest order 10,000.00 PKR, paid within 15 days, note "Ask for Bilal himself"',
    );
  });

  it("takes a number that starts with 00, and refuses a local one, whose country would be a guess", async () => {
    expect(data<Supplier>(await manager("add_supplier", { name: "One", phone: "0092 300 7654321" })).phone).toBe("+923007654321");
    expect(refusal(await manager("add_supplier", { name: "Two", phone: "0300 7654321" }))).toContain("phone must be a number with + and its country code");
  });

  it("refuses a name that is taken, whatever its capitals, and is for managers", async () => {
    expect(refusal(await manager("add_supplier", { name: "KARIM traders" }))).toBe(
      'Supplier 1 is already called "KARIM traders". Change that one with update_supplier, or use another name.',
    );
    expect(refusal(await staff("add_supplier", { name: "Three" }))).toBe(
      "Only a manager can add suppliers. Your role in this company is staff. Nothing was changed.",
    );
  });
});

describe("update_supplier", () => {
  it("changes what was given, clears what is null and keeps the rest", async () => {
    const changed = data<Supplier>(await manager("update_supplier", { supplier: "Karim Traders", phone: null, minimum_order: "0", payment_days: 0 }));
    expect(changed).toMatchObject({ number: 1, phone: null, minimum_order: "0.00", payment_days: 0, delivery_days: 2, note: "Closed on Fridays" });
  });

  it("retires a supplier only when no order to them is open, and then nobody can order from them", async () => {
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    expect(refusal(await manager("update_supplier", { supplier: "2", active: false }))).toBe(
      `"Sohail Wholesale" still has open orders (${order.number}), so they can't be retired yet. Nothing was changed.`,
    );
    data(await manager("cancel_purchase_order", { order_number: order.number, reason: "They closed" }));
    expect(data<Supplier>(await manager("update_supplier", { supplier: "2", active: false })).active).toBe(false);
    expect(refusal(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 1 }] }))).toContain(
      '"Sohail Wholesale" is retired. A manager can bring them back with update_supplier.',
    );
    expect((await staff("list_suppliers")).text).not.toContain("Sohail");
    expect((await staff("list_suppliers", { include_retired: true })).text).toContain("retired");
  });

  it("is for managers", async () => {
    expect(refusal(await staff("update_supplier", { supplier: "1", payment_days: 30 }))).toContain("Only a manager can change suppliers.");
  });
});

describe("set_supplier_prices", () => {
  it("saves new prices, says what they were, and takes a product off the list", async () => {
    const result = await manager("set_supplier_prices", {
      supplier: "1",
      prices: [
        { product: "RICE", unit_price: "6650.5" },
        { product: "TEA", unit_price: "910" },
        { product: "SUGAR", unit_price: "150" },
        { product: "OIL", unit_price: null },
      ],
    });
    expect(data<Prices>(result).prices.map(({ code, before, after }) => [code, before, after])).toEqual([
      ["RICE", "6500.00", "6650.50"],
      ["TEA", null, "910.00"],
      ["SUGAR", "150.00", "150.00"],
      ["OIL", "560.00", null],
    ]);
    expect(result.text).toContain('RICE "Basmati rice 25 kg": 6,650.50 PKR a bag, was 6,500.00 PKR');
    expect(result.text).toContain('SUGAR "Sugar": 150.00 PKR a kg, as before');
    expect(result.text).toContain('OIL "Cooking oil 1 litre": taken off their list (was 560.00 PKR)');
  });

  it("keeps the date of a price that didn't change", async () => {
    await asOwner((owner) => owner.query(`UPDATE public.supplier_prices SET since = '2026-01-05T00:00:00Z' WHERE org_id = $1`, [shop.orgId]));
    data(await manager("set_supplier_prices", { supplier: "1", prices: [{ product: "RICE", unit_price: "6500.00" }, { product: "OIL", unit_price: "580" }] }));
    const { prices } = data<{ prices: { code: string; since: string }[] }>(await staff("get_supplier", { supplier: "1" }));
    const since = Object.fromEntries(prices.map((price) => [price.code, price.since]));
    expect(since.RICE).toBe("2026-01-05");
    expect(since.OIL).toBe(new Date().toISOString().slice(0, 10));
  });

  it("refuses a price of nothing, and is for managers, because a saved price needs no approval", async () => {
    expect(refusal(await manager("set_supplier_prices", { supplier: "1", prices: [{ product: "RICE", unit_price: "0.00" }] }))).toContain("unit_price must be above 0");
    expect(refusal(await staff("set_supplier_prices", { supplier: "1", prices: [{ product: "RICE", unit_price: "1" }] }))).toBe(
      "Only a manager can change prices. Your role in this company is staff. Nothing was changed.",
    );
  });
});

describe("reading suppliers", () => {
  it("lists them by number with their prices and open orders counted, page by page", async () => {
    await staff("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 30 }] });
    await asOwner((owner) =>
      owner.query(`INSERT INTO public.suppliers (org_id, supplier_number, name) SELECT $1, n, 'Supplier ' || n FROM generate_series(3, 30) AS n`, [shop.orgId]),
    );
    interface Page {
      suppliers: { number: number; products: number; open_orders: number }[];
      next_cursor?: string;
    }
    const first = data<Page>(await staff("list_suppliers"));
    expect(first.suppliers.slice(0, 2).map(({ number, products, open_orders }) => [number, products, open_orders])).toEqual([
      [1, 3, 1],
      [2, 2, 0],
    ]);
    const second = data<Page>(await staff("list_suppliers", { cursor: first.next_cursor }));
    expect([...first.suppliers, ...second.suppliers].map((supplier) => supplier.number)).toEqual(Array.from({ length: 30 }, (_, index) => index + 1));
    expect(second.next_cursor).toBeUndefined();
  });

  it("shows one supplier with what they charge and what is open with them", async () => {
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "Karim Traders", lines: [{ product: "OIL", quantity: 30 }] }));
    const result = await staff("get_supplier", { supplier: "1" });
    expect(data(result)).toMatchObject({
      name: "Karim Traders",
      note: "Closed on Fridays",
      more_prices: false,
      prices: [
        { code: "RICE", unit_price: "6500.00" },
        { code: "OIL", unit_price: "560.00" },
        { code: "SUGAR", unit_price: "150.00" },
      ],
      open_orders: [{ number: order.number, status: "waiting_for_approval", total: "16800.00", late: false }],
    });
    expect(result.text).toContain(`${order.number}: waiting for approval, 16,800.00 PKR`);
  });

  it("says so when a company has none yet", async () => {
    const empty = await newShop({ filled: false });
    expect((await (await callerFor(empty.staff))("list_suppliers")).text).toBe("No suppliers yet. A manager can add one with add_supplier.");
  });
});
