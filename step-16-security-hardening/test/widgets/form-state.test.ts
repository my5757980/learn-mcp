import { describe, expect, it } from "vitest";
import {
  type Draft,
  type FormData,
  type FormState,
  type SavedOrder,
  checkDraft,
  countErrors,
  createOrderArguments,
  edit,
  finishSending,
  initialState,
  lineToFocus,
  savedLine,
  sendHint,
  startSending,
  statusOf,
} from "../../widgets/order-form/form-state.ts";

// The order form's state (FR-010; contracts/screens-and-ci.md, "Order form"; data-model.md, "What
// each screen keeps while open"): pure functions, checked in Node. The limits come from
// src/shared/order-rules.ts, the same module create_order's input schema uses.

const DATA: FormData = {
  currency: "PKR",
  today: "2026-12-07",
  customers: [
    { customer_id: 1, name: "Ali Traders", city: "Karachi" },
    { customer_id: 2, name: "Bano Store", city: "Lahore" },
  ],
  customers_left_out: 0,
  products: [
    { product_code: "P-1", name: "Green Tea", category: "Tea", unit_price: "500.00" },
    { product_code: "P-2", name: "Basmati Rice", category: "Rice", unit_price: "2000.00" },
  ],
  products_left_out: 0,
};

const ORDER: SavedOrder = {
  order_id: 1043,
  order_date: "2026-12-07",
  customer_id: 1,
  customer: "Ali Traders",
  city: "Karachi",
  currency: "PKR",
  lines: [
    { product_code: "P-1", product: "Green Tea", quantity: 2, unit_price: "500.00", line_total: "1000.00" },
    { product_code: "P-2", product: "Basmati Rice", quantity: 1, unit_price: "2000.00", line_total: "2000.00" },
  ],
  total: "3000.00",
  created_at: "2026-12-07T10:15:00.000Z",
};

/** A draft with every field right: customer 1, four of P-1, today. */
function filled(): FormState {
  let state = initialState(DATA);
  state = edit(state, { kind: "customer", value: "1" });
  state = edit(state, { kind: "product", key: 0, value: "P-1" });
  return edit(state, { kind: "quantity", key: 0, value: "4" });
}

/** A draft from its parts, for checkDraft. */
function draft(parts: { customer_id?: string; order_date?: string; lines?: [string, string][] }): Draft {
  const lines = (parts.lines ?? [["P-1", "4"]]).map(([product_code, quantity], key) => ({ key, product_code, quantity }));
  return { customer_id: parts.customer_id ?? "1", order_date: parts.order_date ?? "2026-12-07", lines };
}

describe("the order form's checks", () => {
  it("starts with no customer, one line of quantity 1 and today's date, showing no errors yet", () => {
    const state = initialState(DATA);
    expect(state.draft).toEqual({ customer_id: "", lines: [{ key: 0, product_code: "", quantity: "1" }], order_date: "2026-12-07" });
    expect(state.phase).toBe("idle");
    expect(state.checked).toBe(false);
  });

  it("passes a draft with every field right", () => {
    expect(countErrors(checkDraft(draft({}), DATA.today))).toBe(0);
    expect(sendHint(checkDraft(draft({}), DATA.today), draft({}))).toBeUndefined();
  });

  it("asks for a customer", () => {
    expect(checkDraft(draft({ customer_id: "" }), DATA.today).customer).toBe("Choose a customer.");
  });

  it("asks for 1 to 20 lines", () => {
    expect(checkDraft(draft({ lines: [] }), DATA.today).lines).toBe("Add at least one line.");
    const many = Array.from({ length: 21 }, (_, n): [string, string] => [`P-${n + 1}`, "1"]);
    expect(checkDraft(draft({ lines: many }), DATA.today).lines).toBe(
      "An order can have at most 20 lines. Put the rest in another order.",
    );
    expect(checkDraft(draft({ lines: many.slice(0, 20) }), DATA.today).lines).toBeUndefined();
  });

  it.each(["0", "1001", "2.5", "", "1e3", "-1"])("refuses a quantity of %j", (quantity) => {
    expect(checkDraft(draft({ lines: [["P-1", quantity]] }), DATA.today).quantity).toEqual({
      0: "Enter a whole number from 1 to 1,000.",
    });
  });

  it.each(["1", "1000", "007"])("takes a quantity of %j", (quantity) => {
    expect(checkDraft(draft({ lines: [["P-1", quantity]] }), DATA.today).quantity).toEqual({});
  });

  it("asks for a product on each line, and each product once", () => {
    const errors = checkDraft(draft({ lines: [["P-1", "1"], ["", "2"], ["P-1", "3"]] }), DATA.today);
    expect(errors.product).toEqual({ 1: "Choose a product.", 2: "P-1 is already on line 1." });
  });

  it("refuses a product whose code create_order wouldn't take (PRODUCT_CODE_PATTERN, which both use)", () => {
    const errors = checkDraft(draft({ lines: [["SKU 100", "1"], ["P-1", "1"]] }), DATA.today);
    expect(errors.product).toEqual({ 0: 'Product code "SKU 100" can\'t be ordered: codes are 1 to 32 letters, digits, - or _.' });
  });

  it("refuses a date after today, or one that isn't a real date", () => {
    expect(checkDraft(draft({ order_date: "2026-12-08" }), DATA.today).date).toBe("The date can't be after today, 2026-12-07.");
    expect(checkDraft(draft({ order_date: "2026-02-30" }), DATA.today).date).toBe("Enter a real date, written YYYY-MM-DD.");
    expect(checkDraft(draft({ order_date: "" }), DATA.today).date).toBe("Enter a real date, written YYYY-MM-DD.");
    expect(checkDraft(draft({ order_date: "2026-11-30" }), DATA.today).date).toBeUndefined();
  });

  it("says next to the button what is missing", () => {
    const bad = draft({ customer_id: "", lines: [["P-1", "0"], ["", "1"]], order_date: "2026-12-08" });
    expect(sendHint(checkDraft(bad, DATA.today), bad)).toBe(
      "Before recording: choose a customer, fix line 1's quantity, fix line 2's product, fix the date.",
    );
  });
});

describe("the order form's lines", () => {
  it("adds lines up to 20, then no more", () => {
    let state = initialState(DATA);
    for (let n = 0; n < 25; n++) state = edit(state, { kind: "add-line" });
    expect(state.draft.lines).toHaveLength(20);
    expect(new Set(state.draft.lines.map((line) => line.key)).size).toBe(20);
  });

  it("removes the line asked for, keeping the others' keys", () => {
    let state = edit(initialState(DATA), { kind: "add-line" });
    state = edit(state, { kind: "add-line" });
    state = edit(state, { kind: "remove-line", key: 1 });
    expect(state.draft.lines.map((line) => line.key)).toEqual([0, 2]);
  });

  // The focused button goes when its line does, and a new line is where the person types next.
  it("gives the focus to a new line, or to the line that took a removed line's place", () => {
    expect(lineToFocus([0], [0, 1])).toBe(1);
    expect(lineToFocus([0, 1, 2], [0, 2])).toBe(2);
    expect(lineToFocus([0, 1, 2], [1, 2])).toBe(1);
    expect(lineToFocus([0, 1, 2], [0, 1])).toBe(1);
    expect(lineToFocus([0, 1], [0, 1])).toBeUndefined();
  });
});

describe("sending the order", () => {
  it("won't send a draft with errors, and shows the errors from then on", () => {
    const { state, call } = startSending(initialState(DATA));
    expect(call).toBeUndefined();
    expect(state.phase).toBe("idle");
    expect(state.checked).toBe(true);
    expect(statusOf(state)).toEqual({ message: "The order wasn't sent: fix the fields marked below.", tone: "error" });
  });

  it("goes idle, then sending with one create_order call, then saved, which is final", () => {
    const { state: sending, call } = startSending(filled());
    expect(sending.phase).toBe("sending");
    expect(call).toEqual({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 4 }], order_date: "2026-12-07" });
    expect(statusOf(sending)).toEqual({ message: "Recording the order…", tone: "info" });
    const saved = finishSending(sending, { ok: true, order: ORDER });
    expect(saved.phase).toBe("saved");
    expect(saved.saved).toEqual(ORDER);
    expect(statusOf(saved)).toEqual({ message: "Order 1043 recorded: 2 lines, total PKR 3,000.00.", tone: "success" });
    // Saved is final: no edit, no second send, no late answer changes it.
    expect(edit(saved, { kind: "customer", value: "2" })).toBe(saved);
    expect(startSending(saved)).toEqual({ state: saved });
    expect(finishSending(saved, { ok: false, answered: true, message: "Too late." })).toBe(saved);
  });

  it("makes no second call while one is sending, and takes no edits then", () => {
    const { state: sending } = startSending(filled());
    expect(startSending(sending)).toEqual({ state: sending });
    expect(edit(sending, { kind: "quantity", key: 0, value: "9" })).toBe(sending);
  });

  it("goes sending, then refused with the tool's words, and stays editable", () => {
    const { state: sending } = startSending(filled());
    const message = "Customer 1 isn't one of this company's customers.";
    const refused = finishSending(sending, { ok: false, answered: true, message });
    expect(refused.phase).toBe("refused");
    expect(statusOf(refused)).toEqual({ message, tone: "error" });
    const changed = edit(refused, { kind: "customer", value: "2" });
    expect(changed.draft.customer_id).toBe("2");
    const again = startSending(changed);
    expect(again.state.phase).toBe("sending");
    expect(again.call).toEqual({ customer_id: 2, lines: [{ product_code: "P-1", quantity: 4 }], order_date: "2026-12-07" });
  });

  it("goes sending, then unknown when no answer came back, which is final, since the order may exist", () => {
    const { state: sending } = startSending(filled());
    const unknown = finishSending(sending, { ok: false, answered: false, message: "No answer came back from the server." });
    expect(unknown.phase).toBe("unknown");
    expect(statusOf(unknown)).toEqual({
      message:
        "No answer came back from the server. This order may or may not have been recorded: before recording it " +
        "again, ask in the chat for the newest orders.",
      tone: "error",
    });
    // No edit and no second send, so a lost answer can't turn into a second order.
    expect(edit(unknown, { kind: "customer", value: "2" })).toBe(unknown);
    expect(startSending(unknown)).toEqual({ state: unknown });
    expect(finishSending(unknown, { ok: true, order: ORDER })).toBe(unknown);
  });

  it("always sends the date shown, today's included, so a form left open past midnight keeps its date", () => {
    expect(createOrderArguments(draft({}))).toEqual({
      customer_id: 1,
      lines: [{ product_code: "P-1", quantity: 4 }],
      order_date: "2026-12-07",
    });
    expect(createOrderArguments(draft({ order_date: "2026-12-01" }))).toMatchObject({ order_date: "2026-12-01" });
  });

  it("tells the model the new order in one line, with stored names quoted as data", () => {
    expect(savedLine(ORDER)).toBe(
      'The person recorded order 1043 in the order form: "Ali Traders", "Karachi", dated 2026-12-07, 2 lines, total PKR 3,000.00.',
    );
  });
});
