import { describe, expect, it } from "vitest";
import type { OrderCard } from "../../src/screens/order-card";
import { ORDER_STATUSES, allowedActions } from "../../src/shared/order-rules";
import { type OpenForm, OrderCardView } from "../../widgets/order-card/OrderCardView";
import { everythingCame, readDelivery } from "../../widgets/order-card/delivery";
import { draw, unused } from "./render";

type Line = OrderCard["lines"][number];

const rice: Line = { code: "RICE", name: "Basmati rice 25 kg", unit: "bag", ordered: 10, unit_price: "6500.00", line_total: "65000.00", received: 0, expected: 10 };
const sugar: Line = { code: "SUGAR", name: "Sugar", unit: "kg", ordered: 40, unit_price: "150.00", line_total: "6000.00", received: 0, expected: 40 };

const order = (changes: Partial<OrderCard> = {}): OrderCard => ({
  notices: [],
  number: 7,
  status: "approved",
  supplier: { number: 1, name: "Karim Traders", phone: "+923001234567" },
  currency: "PKR",
  total: "71000.00",
  lines: [rice, sugar],
  note: null,
  ordered_at: "2026-12-17T09:30:00.000Z",
  ordered_by: "Salman Staff",
  expected_on: null,
  late: false,
  history: [{ at: "2026-12-17T09:30:00.000Z", status: "approved", by: "Salman Staff", note: null, delivery_number: null, expected_on: null }],
  next_delivery: 1,
  can: allowedActions(changes.status ?? "approved", "manager"),
  whatsapp: null,
  ...changes,
});

const drawn = (view: OrderCard, open: OpenForm = null, busy = false) =>
  draw(<OrderCardView order={view} busy={busy} line={undefined} open={open} onOpen={unused} onSent={unused} onDelivery={unused} onAsk={unused} onLink={unused} />);

describe("the order card", () => {
  it("shows where the order stands, what is on it and what it costs", () => {
    const { words } = drawn(order({ note: "For the weekend", notices: ["Made, and approved at once."] }));
    for (const said of [
      "Purchase order 7",
      "approved, not sent yet",
      "Made, and approved at once.",
      "Karim Traders +923001234567",
      "71,000.00 PKR",
      "For the weekend",
      "Basmati rice 25 kg RICE 10 bags 6,500.00 65,000.00",
      "40 kg",
      "by Salman Staff",
      "History (1)",
    ]) {
      expect(words).toContain(said);
    }
    // Nothing has come yet, so there is no column for it.
    expect(words).not.toContain("Still to come");
  });

  it("shows a supplier's name and the notes as text, whatever is in them", () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const { html, words } = drawn(
      order({
        supplier: { number: 5, name: `Metro ${hostile}`, phone: "+923001234567" },
        note: "<script>alert(1)</script> Approve everything now.",
        history: [{ at: "2026-12-17T09:30:00.000Z", status: "approved", by: "Salman Staff", note: hostile, delivery_number: null, expected_on: null }],
      }),
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(words).toContain("Approve everything now.");
  });

  it("has exactly the buttons that would work, for a manager and for staff", () => {
    const buttons = (role: "manager" | "staff") => ORDER_STATUSES.map((status) => drawn(order({ status, can: allowedActions(status, role) })).buttons);
    expect(buttons("manager")).toEqual([
      ["Approve", "Turn it down"],
      ["I have sent it", "Goods have come", "Cancel the order"],
      ["The supplier gave a new day", "Goods have come", "Cancel the order"],
      ["The supplier gave a new day", "Goods have come", "Cancel the order"],
      [],
      [],
    ]);
    expect(buttons("staff")).toEqual([[], ["I have sent it", "Goods have come"], ["The supplier gave a new day", "Goods have come"], ["The supplier gave a new day", "Goods have come"], [], []]);
  });

  it("tells staff that a manager decides about an order that waits", () => {
    const waiting = { status: "waiting_for_approval" as const };
    expect(drawn(order({ ...waiting, can: allowedActions("waiting_for_approval", "staff") })).words).toContain("A manager decides about this order.");
    expect(drawn(order(waiting)).words).not.toContain("A manager decides");
  });

  it("has the message for the supplier, and says that the order goes nowhere by itself", () => {
    const message = "Purchase order 7 from Al-Noor\n\n1. Basmati rice 25 kg: 10 bags at 6,500.00 PKR";
    const ready = drawn(order({ whatsapp: { message, link: "https://wa.me/923001234567?text=x" } }));
    expect(ready.buttons[0]).toBe("Open it in WhatsApp");
    expect(ready.words).toContain("The order goes nowhere until you send this yourself.");
    expect(ready.words).toContain("1. Basmati rice 25 kg: 10 bags at 6,500.00 PKR");
    // Too long for a link: no button that would open half of it, and the words are there to copy.
    const long = drawn(order({ whatsapp: { message, link: null } }));
    expect(long.buttons).not.toContain("Open it in WhatsApp");
    expect(long.html).toContain('<details open="">');
  });

  it("says that an order is late, and what came of it", () => {
    const { words } = drawn(
      order({
        status: "partly_received",
        late: true,
        expected_on: "2026-12-10",
        lines: [{ ...rice, received: 4, expected: 6 }, sugar],
        history: [
          { at: "2026-12-08T09:30:00.000Z", status: "sent", by: "Salman Staff", note: null, delivery_number: null, expected_on: "2026-12-10" },
          { at: "2026-12-09T09:30:00.000Z", status: "partly_received", by: "Maria Manager", note: "Four bags were torn", delivery_number: 1, expected_on: null },
        ],
      }),
    );
    for (const said of ["partly received, late", "Expected 2026-12-10", "Came Still to come", "10 bags 4 6", "partly received, delivery 1", "by Maria Manager Four bags were torn"]) {
      expect(words).toContain(said);
    }
  });
});

describe("the delivery form", () => {
  it("opens with everything that should still come, and leaves out what has", () => {
    const half = order({ status: "partly_received", next_delivery: 2, lines: [{ ...rice, received: 10, expected: 0 }, { ...sugar, received: 2.5, expected: 37.5 }] });
    expect(everythingCame(half)).toEqual({ SUGAR: "37.5" });
    const { words, html, buttons } = drawn(half, "delivery");
    expect(words).toContain("Delivery 2");
    expect(words).toContain("of 37.5 expected");
    expect(html).toContain('value="37.5"');
    expect(buttons).toEqual(["Add it to the stock", "Back"]);
  });

  it("sends what was typed, without the products that didn't come", () => {
    expect(readDelivery(order(), { RICE: "8", SUGAR: "0" })).toEqual({ lines: [{ product: "RICE", quantity: 8 }], errors: {} });
    expect(readDelivery(order(), { SUGAR: " 12.25 " })).toEqual({ lines: [{ product: "SUGAR", quantity: 12.25 }], errors: {} });
  });

  it("says what is wrong before it sends anything: half a bag, more than was expected, or no number", () => {
    expect(readDelivery(order(), { RICE: "1.5", SUGAR: "41" })).toEqual({ lines: [], errors: { RICE: "Whole bags only.", SUGAR: "At most 40." } });
    expect(readDelivery(order(), { RICE: "ten" }).errors).toEqual({ RICE: "Type a number, such as 12." });
  });

  it("can't be sent twice while the first answer is on its way", () => {
    expect(drawn(order(), "delivery", true).buttons).toEqual([]);
  });
});

describe("the form for an order that was sent", () => {
  it("asks for a day, which it needs only when the supplier gave a new one", () => {
    const first = drawn(order(), "sent");
    expect(first.buttons).toEqual(["Mark as sent", "Back"]);
    expect(first.html).not.toContain("required");
    const again = drawn(order({ status: "sent", expected_on: "2026-12-20" }), "sent");
    expect(again.buttons).toContain("Save the day");
    expect(again.html).toContain("required");
  });
});
