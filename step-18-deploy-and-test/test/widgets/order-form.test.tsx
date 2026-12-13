import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderForm } from "../../widgets/order-form/OrderForm.tsx";
import {
  type FormData,
  type FormState,
  type SavedOrder,
  edit,
  finishSending,
  initialState,
  startSending,
} from "../../widgets/order-form/form-state.ts";

// The order form (FR-010, FR-013, FR-016 to FR-019; contracts/screens-and-ci.md, "Order form"),
// rendered to static HTML in Node: what a screen reader and a keyboard user get.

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

function filled(): FormState {
  let state = initialState(DATA);
  state = edit(state, { kind: "customer", value: "1" });
  state = edit(state, { kind: "product", key: 0, value: "P-1" });
  return edit(state, { kind: "quantity", key: 0, value: "4" });
}

function render(state: FormState, data: FormData = DATA): string {
  return renderToStaticMarkup(<OrderForm data={data} state={state} onEdit={() => {}} onSend={() => {}} />);
}

/** The opening tag of the element with this id; React orders attributes its own way. */
function tagWithId(html: string, id: string): string {
  const tag = new RegExp(`<(input|select|button|p)\\b[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0];
  if (tag === undefined) throw new Error(`no element with id ${id}`);
  return tag;
}

describe("the order form", () => {
  it("labels every field", () => {
    const html = render(initialState(DATA));
    for (const [id, text] of [
      ["customer", "Customer"],
      ["product-0", "Product"],
      ["quantity-0", "Quantity"],
      ["order-date", "Order date"],
    ]) {
      expect(html, id).toMatch(new RegExp(`<label for="${id}">${text}`));
      tagWithId(html, id);
    }
  });

  it("puts the lines in a fieldset with a legend, and names each line's fields with its number", () => {
    const html = render(edit(initialState(DATA), { kind: "add-line" }));
    expect(html).toMatch(/<fieldset[^>]*><legend>Lines<\/legend>/);
    expect(html).toContain('<label for="product-1">Product<span class="visually-hidden"> on line 2</span></label>');
    expect(html).toMatch(/<button type="button"[^>]*>Remove<span class="visually-hidden"> line 2<\/span><\/button>/);
  });

  it("lists the customers and products as options, names as text", () => {
    const data = { ...DATA, customers: [{ customer_id: 7, name: "<img src=x>", city: "Quetta" }] };
    const html = render(initialState(data), data);
    expect(html).toContain("&lt;img src=x&gt;, Quetta (7)");
    expect(html).not.toContain("<img");
    expect(html).toContain("Green Tea (P-1), PKR 500.00");
  });

  it("ties each error to its field once a send was tried", () => {
    expect(render(initialState(DATA))).not.toContain("field-error");
    const { state } = startSending(initialState(DATA));
    const html = render(state);
    const customer = tagWithId(html, "customer");
    expect(customer).toContain('aria-invalid="true"');
    expect(customer).toContain('aria-describedby="customer-error"');
    expect(tagWithId(html, "customer-error")).toBe('<p id="customer-error" class="field-error">');
    expect(html).toContain('<p id="customer-error" class="field-error">Choose a customer.</p>');
    expect(tagWithId(html, "product-0")).toContain('aria-describedby="product-0-error"');
    expect(html).toContain('<p id="product-0-error" class="field-error">Choose a product.</p>');
    expect(tagWithId(html, "quantity-0")).not.toContain("aria-invalid");
  });

  it("says what is missing beside the send button", () => {
    const { state } = startSending(initialState(DATA));
    const html = render(state);
    expect(tagWithId(html, "record")).toContain('aria-describedby="send-hint"');
    expect(html).toContain('<p id="send-hint" class="field-error">Before recording: choose a customer, fix line 1\'s product.</p>'.replaceAll("'", "&#x27;"));
  });

  it("disables the button and says Recording… while sending", () => {
    const html = render(startSending(filled()).state);
    const button = tagWithId(html, "record");
    expect(button).toContain('disabled=""');
    expect(html).toMatch(/id="record"[^>]*>Recording…<\/button>/);
    expect(render(filled())).toMatch(/id="record"[^>]*>Record the order<\/button>/);
    expect(tagWithId(render(filled()), "record")).not.toContain("disabled");
  });

  it("after saving, shows the order's number, lines and total, and locks the form", () => {
    const html = render(finishSending(startSending(filled()).state, { ok: true, order: ORDER }));
    expect(html).toContain("Order 1043 recorded");
    expect(html).toMatch(/<th scope="row">Green Tea \(P-1\)<\/th><td class="num">2<\/td><td class="num">PKR 500\.00<\/td><td class="num">PKR 1,000\.00<\/td>/);
    expect(html).toMatch(/<th scope="row">Total<\/th><td[^>]*><\/td><td[^>]*><\/td><td class="num">PKR 3,000\.00<\/td>/);
    expect(html).toMatch(/<fieldset class="form-body" disabled="">/);
    expect(html).toContain('<p class="status status-success" role="status" aria-live="polite">Order 1043 recorded: 2 lines, total PKR 3,000.00.</p>');
  });

  it("shows a refusal in the tool's words and keeps the form editable", () => {
    const message = "Customer 1 isn't one of this company's customers.";
    const html = render(finishSending(startSending(filled()).state, { ok: false, answered: true, message }));
    expect(html).toContain(`<p class="status status-error" role="status" aria-live="polite">${message.replaceAll("'", "&#x27;")}</p>`);
    expect(html).not.toContain('disabled=""');
  });

  it("when no answer came back, locks the form and says to check the newest orders first", () => {
    const message = "No answer came back from the server.";
    const html = render(finishSending(startSending(filled()).state, { ok: false, answered: false, message }));
    expect(html).toMatch(/<fieldset class="form-body" disabled="">/);
    expect(tagWithId(html, "record")).toContain('disabled=""');
    expect(html).toContain("This order may or may not have been recorded: before recording it again, ask in the chat for the newest orders.");
  });

  it("says why when a list is cut short or empty", () => {
    const message = "Only the first 100 customers by name are listed. For one that isn't, give its customer number in the chat.";
    const data = { ...DATA, customers_left_out: 3, message };
    expect(render(initialState(data), data)).toContain(message.replaceAll("'", "&#x27;"));
  });
});
