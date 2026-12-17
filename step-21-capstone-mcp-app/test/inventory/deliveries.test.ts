import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { OrderCard } from "../../src/screens/order-card";
import { type Caller, type Shop, callerFor, closeCallers, data, ledger, newShop, personIn, refusal, rowsOf } from "../helpers/shop";

// Goods that come for an order: the order and the stock change together, or neither does. A delivery has a number, so
// a double click or a retry adds nothing.

let shop: Shop;
let manager: Caller;
let staff: Caller;
let order: number;

// Eight bags of rice and 40 tins of oil: 74,400.00, within the limit.
beforeEach(async () => {
  shop = await newShop({ approvalLimit: "100000" });
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
  const made = await staff("create_purchase_order", {
    supplier: "1",
    lines: [
      { product: "RICE", quantity: 8 },
      { product: "OIL", quantity: 40 },
    ],
  });
  order = data<OrderCard>(made).number;
  data(await staff("mark_order_sent", { order_number: order }));
});
afterAll(closeCallers);

const receive = (person: Caller, delivery_number: number, lines?: { product: string; quantity: number }[], note?: string) =>
  person("receive_delivery", { order_number: order, delivery_number, ...(lines === undefined ? {} : { lines }), ...(note === undefined ? {} : { note }) });

/** What has come and what is still expected, by code. */
const progress = (card: OrderCard) => Object.fromEntries(card.lines.map((line) => [line.code, [line.received, line.expected]]));

describe("receive_delivery", () => {
  it("takes everything that was expected when nothing else is said", async () => {
    const result = await receive(staff, 1);
    const card = data<OrderCard>(result);
    expect(card).toMatchObject({ status: "received", next_delivery: 2, late: false, can: { approve: false, send: false, receive: false, cancel: false } });
    expect(progress(card)).toEqual({ OIL: [40, 0], RICE: [8, 0] });
    expect(card.notices).toEqual(["Delivery 1 is recorded, and its goods are in stock. Everything on the order has come."]);
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 20, OIL: 40 });
    const { movements } = data<{ movements: { reason: string; order_number: number; delivery_number: number }[] }>(
      await staff("list_stock_movements", { product: "OIL" }),
    );
    expect(movements).toMatchObject([{ reason: "received", order_number: order, delivery_number: 1 }]);
  });

  it("takes an order in parts, and keeps count of what is still expected", async () => {
    const first = data<OrderCard>(await receive(staff, 1, [{ product: "chawal", quantity: 5 }], "Three bags next week"));
    expect(first.status).toBe("partly_received");
    expect(progress(first)).toEqual({ OIL: [0, 40], RICE: [5, 3] });
    expect(first.notices[0]).toContain('Still expected: 3 bags of RICE "Basmati rice 25 kg", 40 tins of OIL "Cooking oil 1 litre".');
    expect(first.history.at(-1)).toMatchObject({ delivery_number: 1, note: "Three bags next week", by: "Salman Staff" });

    const second = data<OrderCard>(await receive(manager, 2, [{ product: "RICE", quantity: 3 }, { product: "OIL", quantity: 39 }]));
    expect(second.status).toBe("partly_received");
    const third = data<OrderCard>(await receive(staff, 3));
    expect(third.status).toBe("received");
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 20, OIL: 40 });
  });

  it("records the same delivery once, however often it is sent", async () => {
    data(await receive(staff, 1, [{ product: "RICE", quantity: 5 }]));
    for (const person of [staff, manager]) {
      const again = data<OrderCard>(await receive(person, 1, [{ product: "RICE", quantity: 5 }]));
      expect(again.notices).toEqual(["Delivery 1 was recorded before, so nothing was added again."]);
      expect(progress(again)).toEqual({ OIL: [0, 40], RICE: [5, 3] });
    }
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 17 });
  });

  it("records it once when two people send it at the same moment", async () => {
    const people = await Promise.all([shop.staff, shop.manager, await personIn(shop.orgId)].map((person) => callerFor(person)));
    const results = await Promise.all(people.map((person) => receive(person, 1, [{ product: "OIL", quantity: 10 }])));
    for (const result of results) expect(result.isError, result.text).toBe(false);
    expect(results.filter((result) => data<OrderCard>(result).notices[0]!.includes("is recorded, and"))).toHaveLength(1);
    expect(await ledger(shop.orgId)).toMatchObject({ OIL: 10 });
  });

  it.each([
    ["more than is still expected", [{ product: "RICE", quantity: 9 }], "still expects 8 bags of RICE"],
    ["something that isn't on the order", [{ product: "SUGAR", quantity: 1 }], "isn't on purchase order"],
    ["half of something that comes whole", [{ product: "RICE", quantity: 0.5 }], "counted in whole bags"],
    ["a good line beside a wrong one", [{ product: "OIL", quantity: 1 }, { product: "RICE", quantity: 9 }], "still expects 8 bags of RICE"],
  ])("refuses %s, and changes neither the order nor the stock", async (_, lines, words) => {
    const before = [await ledger(shop.orgId), await rowsOf(shop.orgId, "purchase_order_events")];
    expect(refusal(await receive(staff, 1, lines))).toContain(words);
    expect([await ledger(shop.orgId), await rowsOf(shop.orgId, "purchase_order_events")]).toEqual(before);
  });

  it("refuses a number that leaves a gap", async () => {
    expect(refusal(await receive(staff, 2))).toBe(`The next delivery of purchase order ${order} is number 1, not 2. Nothing was changed.`);
  });

  it("adds parts of a kilo exactly: three times 0.1 finishes an order of 0.3", async () => {
    const sugar = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 0.3 }] }));
    const statuses: string[] = [];
    for (const delivery_number of [1, 2, 3]) {
      const card = data<OrderCard>(await staff("receive_delivery", { order_number: sugar.number, delivery_number, lines: [{ product: "SUGAR", quantity: 0.1 }] }));
      statuses.push(card.status);
    }
    expect(statuses).toEqual(["partly_received", "partly_received", "received"]);
    expect(await ledger(shop.orgId)).toMatchObject({ SUGAR: 180.8 });
  });
});

describe("an order that is cancelled after a part came", () => {
  it("keeps the goods that came in stock and expects no more", async () => {
    data(await receive(staff, 1, [{ product: "RICE", quantity: 5 }]));
    const card = data<OrderCard>(await manager("cancel_purchase_order", { order_number: order, reason: "They have no more" }));
    expect(card.status).toBe("cancelled");
    expect(card.notices).toEqual(["Cancelled. The supplier has the order already, so tell them."]);
    expect(progress(card)).toEqual({ OIL: [0, 0], RICE: [5, 0] });
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 17 });
    expect(refusal(await receive(staff, 2))).toContain("is cancelled, so it can't be received");
    // Nothing is on its way any more, so the stock table suggests it again.
    const { rows } = data<{ rows: { code: string; on_order: number; to_order: number }[] }>(await staff("show_stock", { search: "oil" }));
    expect(rows).toMatchObject([{ code: "OIL", on_order: 0, to_order: 30 }]);
  });
});

describe("goods that come before anybody marked the order as sent", () => {
  it("are received all the same", async () => {
    const { number } = data<OrderCard>(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    expect(data<OrderCard>(await staff("receive_delivery", { order_number: number, delivery_number: 1 })).status).toBe("received");
    expect(await ledger(shop.orgId)).toMatchObject({ SOAP: 48 });
  });
});
