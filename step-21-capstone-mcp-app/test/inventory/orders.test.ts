import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { dayAfter } from "../../src/inventory/orders";
import type { OrderCard } from "../../src/screens/order-card";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, personIn, refusal, rowsOf } from "../helpers/shop";

// A purchase order's life up to the supplier: who may make one, when it waits for a manager, the decision, and the
// message that takes it there. What comes back is in deliveries.test.ts.

let shop: Shop;
let manager: Caller;
let staff: Caller;

// 52,000 is exactly eight bags of rice at the saved price.
beforeEach(async () => {
  shop = await newShop({ name: "Al-Noor General Store", approvalLimit: "52000" });
  manager = await callerFor(shop.manager);
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

const rice = (quantity: number, unit_price?: string) => ({ product: "RICE", quantity, ...(unit_price === undefined ? {} : { unit_price }) });

describe("create_purchase_order", () => {
  it("approves an order up to the limit at the saved prices, at once, and says why", async () => {
    const result = await staff("create_purchase_order", { supplier: "Karim Traders", lines: [rice(8)], note: "For the weekend" });
    const order = data<OrderCard>(result);
    expect(order).toMatchObject({
      number: 1,
      status: "approved",
      total: "52000.00",
      currency: "PKR",
      note: "For the weekend",
      ordered_by: "Salman Staff",
      supplier: { number: 1, name: "Karim Traders", phone: "+923001234567" },
      notices: ["Made, and approved at once."],
      lines: [{ code: "RICE", ordered: 8, unit_price: "6500.00", line_total: "52000.00", received: 0, expected: 8 }],
      // Staff can send it and receive it. Cancelling it is for managers.
      can: { approve: false, send: true, receive: true, cancel: false },
    });
    expect(order.history).toMatchObject([{ status: "approved", by: "Salman Staff", note: "Within the approval limit of 52,000.00 PKR, at the saved prices." }]);
    expect(result.text).toContain('Purchase order 1 to "Karim Traders": approved, not sent yet, total 52,000.00 PKR.');
  });

  it("lets an order above the limit wait for a manager, by a single rupee too", async () => {
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(8), { product: "SUGAR", quantity: 0.1 }] }));
    expect(order).toMatchObject({ status: "waiting_for_approval", total: "52015.00", whatsapp: null, can: { approve: false, send: false, receive: false, cancel: false } });
    expect(order.notices[0]).toBe("Made. It waits for a manager's approval: Above the approval limit of 52,000.00 PKR.");
  });

  it("lets an order at any other price wait, a lower one too, so nobody gets under the limit that way", async () => {
    const lower = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(20, "0.50")] }));
    expect(lower).toMatchObject({ status: "waiting_for_approval", total: "10.00" });
    expect(lower.history[0]!.note).toBe("1 price isn't the supplier's saved one.");
    // The saved price, written another way, is the saved price.
    expect(data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(1, "6500")] })).status).toBe("approved");
  });

  it("asks for the price when the supplier has none saved, and then waits for a manager", async () => {
    expect(refusal(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "TEA", quantity: 5 }] }))).toContain(
      '"Karim Traders" has no saved price for TEA "Tea 900 g". Ask the person for the price',
    );
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "TEA", quantity: 5, unit_price: "900" }] }));
    expect(order).toMatchObject({ status: "waiting_for_approval", total: "4500.00" });
  });

  it("warns about an order below the supplier's smallest one, and about goods that are on order already", async () => {
    data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 40 }] }));
    const { notices } = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 10 }] }));
    expect(notices).toEqual([
      "Made, and approved at once.",
      'The total is below the smallest order "Karim Traders" accepts, 5,000.00 PKR.',
      'Already on order before this one: 40 kg of SUGAR "Sugar".',
    ]);
  });

  it("saves nothing when one line is wrong", async () => {
    for (const line of [{ product: "SOAP", quantity: 1.5 }, { product: "ketchup", quantity: 1 }, { product: "chawal", quantity: 1 }]) {
      refusal(await staff("create_purchase_order", { supplier: "1", lines: [rice(1), line] }));
    }
    for (const table of ["purchase_orders", "purchase_order_lines", "purchase_order_events"]) expect(await rowsOf(shop.orgId, table), table).toBe(0);
  });

  it("counts orders from 1 in each company, without a gap, however close together they come", async () => {
    const people = await Promise.all([shop.staff, shop.manager, await personIn(shop.orgId), await personIn(shop.orgId)].map((person) => callerFor(person)));
    const orders = await Promise.all(people.map((person) => person("create_purchase_order", { supplier: "1", lines: [rice(1)] })));
    expect(orders.map((order) => data<OrderCard>(order).number).toSorted((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  });

  it("makes every order wait in a company that never set a limit", async () => {
    const careful = await newShop();
    const order = data<OrderCard>(await (await callerFor(careful.manager))("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 1 }] }));
    expect(order.status).toBe("waiting_for_approval");
    expect(order.history[0]!.note).toBe("Every order here needs an approval.");
  });
});

describe("a manager's decision", () => {
  let waiting: number;
  beforeEach(async () => {
    waiting = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(10)] })).number;
  });

  it("approves the order, and it can be sent", async () => {
    const order = data<OrderCard>(await manager("approve_purchase_order", { order_number: waiting }));
    expect(order).toMatchObject({ status: "approved", notices: ["Approved."], can: { approve: false, send: true, receive: true, cancel: true } });
    expect(order.history.map((event) => [event.status, event.by])).toEqual([
      ["waiting_for_approval", "Salman Staff"],
      ["approved", "Maria Manager"],
    ]);
    expect(refusal(await manager("approve_purchase_order", { order_number: waiting }))).toBe(
      `Purchase order ${waiting} is approved, not sent yet, so it can't be approved. Nothing was changed.`,
    );
  });

  it("turns the order down with a reason, and then nothing can be done with it", async () => {
    const order = data<OrderCard>(await manager("cancel_purchase_order", { order_number: waiting, reason: "Rice is cheaper next week" }));
    expect(order).toMatchObject({ status: "cancelled", notices: ["Cancelled."], can: { approve: false, send: false, receive: false, cancel: false } });
    expect(order.history.at(-1)).toMatchObject({ status: "cancelled", by: "Maria Manager", note: "Rice is cheaper next week" });
    expect(order.lines[0]!.expected).toBe(0);
    for (const [tool, args] of [
      ["approve_purchase_order", {}],
      ["mark_order_sent", {}],
      ["receive_delivery", { delivery_number: 1 }],
      ["cancel_purchase_order", { reason: "Again" }],
    ] as const) {
      expect(refusal(await manager(tool, { order_number: waiting, ...args })), tool).toContain(`Purchase order ${waiting} is cancelled, so it can't be`);
    }
  });

  it("isn't for staff", async () => {
    expect(refusal(await staff("approve_purchase_order", { order_number: waiting }))).toBe(
      "Only a manager can approve orders. Your role in this company is staff. Nothing was changed.",
    );
    expect(refusal(await staff("cancel_purchase_order", { order_number: waiting, reason: "Mine" }))).toContain("Only a manager can cancel orders.");
  });

  it("is taken once, when two managers approve at the same time", async () => {
    const second = await callerFor(await personIn(shop.orgId, "manager"));
    const results = await Promise.all([manager, second].map((person) => person("approve_purchase_order", { order_number: waiting })));
    expect(results.filter((result) => !result.isError)).toHaveLength(1);
    const { history } = data<OrderCard>(await staff("show_purchase_order", { order_number: waiting }));
    expect(history.map((event) => event.status)).toEqual(["waiting_for_approval", "approved"]);
  });

  it("comes before anything else: an order that waits can't be sent or received", async () => {
    expect(refusal(await staff("mark_order_sent", { order_number: waiting }))).toContain("A manager approves it first, with approve_purchase_order.");
    expect(refusal(await staff("receive_delivery", { order_number: waiting, delivery_number: 1 }))).toContain("A manager approves it first");
  });
});

describe("the way to the supplier", () => {
  it("is a WhatsApp message with every line, and a link that opens it for their number", async () => {
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(2), { product: "SUGAR", quantity: 12.5 }], note: "Not for the supplier" }));
    expect(order.whatsapp!.message).toBe(
      [
        "Purchase order 1 from Al-Noor General Store to Karim Traders",
        "",
        "1. Basmati rice 25 kg: 2 bags at 6,500.00 PKR",
        "2. Sugar: 12.5 kg at 150.00 PKR",
        "",
        "Total: 14,875.00 PKR",
        "Please confirm the prices and the delivery day.",
      ].join("\n"),
    );
    const link = new URL(order.whatsapp!.link!);
    expect(link.origin + link.pathname).toBe("https://wa.me/923001234567");
    expect(link.searchParams.get("text")).toBe(order.whatsapp!.message);
  });

  it("opens WhatsApp without a number when none is saved", async () => {
    const order = data<OrderCard>(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    expect(order.whatsapp!.link).toMatch(/^https:\/\/wa\.me\/\?text=Purchase/);
  });

  it("is marked by the person, with the supplier's usual day unless they gave another", async () => {
    const [first, second] = [
      data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(1)] })),
      data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(1)] })),
    ];
    const sent = data<OrderCard>(await staff("mark_order_sent", { order_number: first.number }));
    expect(sent).toMatchObject({ status: "sent", expected_on: dayAfter(2), late: false, notices: [`Marked as sent. The goods should come on ${dayAfter(2)}.`] });
    expect(data<OrderCard>(await staff("mark_order_sent", { order_number: second.number, expected_on: dayAfter(5) })).expected_on).toBe(dayAfter(5));
  });

  it("takes the supplier's new day later, and nothing else", async () => {
    const { number } = data<OrderCard>(await staff("create_purchase_order", { supplier: "1", lines: [rice(1)] }));
    data(await staff("mark_order_sent", { order_number: number }));
    expect(refusal(await staff("mark_order_sent", { order_number: number }))).toContain("is marked as sent already. To record a new date from the supplier, give expected_on.");
    const moved = data<OrderCard>(await staff("mark_order_sent", { order_number: number, expected_on: dayAfter(9) }));
    expect(moved).toMatchObject({ status: "sent", expected_on: dayAfter(9), notices: [`Saved the new day: ${dayAfter(9)}.`] });
  });

  it("has no day when nobody knows one", async () => {
    const { number } = data<OrderCard>(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    const sent = data<OrderCard>(await staff("mark_order_sent", { order_number: number }));
    expect(sent).toMatchObject({ status: "sent", expected_on: null, late: false });
    expect(sent.notices[0]).toContain("No day is known for the goods");
  });

  it.each([
    ["in the past", dayAfter(-3), "expected_on can't be in the past"],
    ["more than a year away", dayAfter(400), "expected_on must be within a year"],
    ["that isn't one", "2027-02-30", "expected_on must be a day as YYYY-MM-DD"],
  ])("refuses a day %s", async (_, expected_on, words) => {
    expect(refusal(await staff("mark_order_sent", { order_number: 1, expected_on }))).toContain(words);
  });
});

describe("list_purchase_orders", () => {
  interface Page {
    orders: { number: number; supplier: string; status: string; total: string; late: boolean }[];
    next_cursor?: string;
  }
  const numbers = (page: Page) => page.orders.map((order) => order.number);

  it("shows the open ones, or what was asked for", async () => {
    // 1 waits, 2 is cancelled, 3 is late, 4 is approved.
    data(await staff("create_purchase_order", { supplier: "1", lines: [rice(10)] }));
    data(await staff("create_purchase_order", { supplier: "1", lines: [rice(10)] }));
    data(await manager("cancel_purchase_order", { order_number: 2, reason: "Twice" }));
    data(await staff("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 38 }] }));
    data(await staff("mark_order_sent", { order_number: 3, expected_on: dayAfter(-1) }));
    data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 30 }] }));
    const list = async (args: Record<string, unknown>) => numbers(data<Page>(await staff("list_purchase_orders", args)));
    expect(await list({})).toEqual([4, 3, 1]);
    expect(await list({ show: "all" })).toEqual([4, 3, 2, 1]);
    expect(await list({ show: "late" })).toEqual([3]);
    expect(await list({ show: "waiting_for_approval" })).toEqual([1]);
    expect(await list({ show: "cancelled" })).toEqual([2]);
    expect(await list({ supplier: "Sohail Wholesale" })).toEqual([3]);
    expect(await list({ product: "chawal", show: "all" })).toEqual([2, 1]);
    expect(await list({ show: "received" })).toEqual([]);
    const late = await staff("list_purchase_orders", { show: "late" });
    expect(late.text).toContain(`3 to "Sohail Wholesale": sent, waiting for the goods, 3,230.00 PKR, 1 product, made ${dayAfter(0)}, expected ${dayAfter(-1)} (late)`);
  });

  it("pages back through older ones", async () => {
    const people = await Promise.all([shop.staff, shop.manager].map((person) => callerFor(person)));
    for (let made = 0; made < 22; made++) data(await people[made % 2]!("create_purchase_order", { supplier: "1", lines: [{ product: "OIL", quantity: 10 }] }));
    const first = data<Page>(await staff("list_purchase_orders"));
    const second = data<Page>(await staff("list_purchase_orders", { cursor: first.next_cursor }));
    expect([...numbers(first), ...numbers(second)]).toEqual(Array.from({ length: 22 }, (_, index) => 22 - index));
    expect(second.next_cursor).toBeUndefined();
  });

  it("answers the same for another number that isn't there", async () => {
    expect(refusal(await staff("show_purchase_order", { order_number: 99 }))).toBe("There is no purchase order 99 here. list_purchase_orders shows them.");
  });
});
