import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderForm } from "../../widgets/order-form/OrderForm.tsx";
import { type FormData, initialState } from "../../widgets/order-form/form-state.ts";
import { OrdersTable } from "../../widgets/orders-table/OrdersTable.tsx";
import type { OrdersOutput } from "../../widgets/orders-table/paging.ts";

// Step 16 (specs/step-16-security-hardening/spec.md US4): a stored name holding HTML or script is shown
// as text in the screens, never run. React escapes text, and no screen sets HTML directly.

const MARKUP = `<img src=x onerror="alert('stockroom')">`;
const SCRIPT = `<script>alert('stockroom')</script>`;

const VIEW: OrdersOutput = {
  currency: "PKR",
  sales_threshold: "5000.00",
  filters: { from_date: null, to_date: null, customer_id: null, product_code: null },
  page_size: 20,
  orders: [{ order_id: 7, order_date: "2026-12-01", customer_id: 3, customer: MARKUP, city: SCRIPT, lines: 1, total: "900.00", large: false }],
  has_more: false,
  next_cursor: null,
};

const DATA: FormData = {
  currency: "PKR",
  today: "2026-12-12",
  customers: [{ customer_id: 3, name: MARKUP, city: SCRIPT }],
  customers_left_out: 0,
  products: [{ product_code: "P-9", name: SCRIPT, category: MARKUP, unit_price: "100.00" }],
  products_left_out: 0,
};

/** Fails if `html` holds a live tag from the stored text, and checks the text is there, escaped. */
function expectShownAsText(html: string): void {
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;img");
  expect(html).toContain("&lt;script&gt;");
}

describe("stored text in the screens", () => {
  it("is text in the orders table", () => {
    const html = renderToStaticMarkup(
      <OrdersTable view={VIEW} loading={false} status={{ message: "1 order shown.", tone: "info" }} onMore={() => {}} />,
    );
    expectShownAsText(html);
  });

  it("is text in the order form", () => {
    const html = renderToStaticMarkup(<OrderForm data={DATA} state={initialState(DATA)} onEdit={() => {}} onSend={() => {}} />);
    expectShownAsText(html);
  });
});
