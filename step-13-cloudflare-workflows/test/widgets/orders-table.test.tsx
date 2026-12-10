import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrdersTable } from "../../widgets/orders-table/OrdersTable.tsx";
import type { OrdersOutput } from "../../widgets/orders-table/paging.ts";

// The orders table (FR-012, FR-016 to FR-019; contracts/screens-and-ci.md, "Orders table"),
// rendered to static HTML in Node: what a screen reader and a keyboard user get.

const VIEW: OrdersOutput = {
  currency: "PKR",
  sales_threshold: "5000.00",
  filters: { from_date: "2026-11-01", to_date: "2026-11-30", customer_id: 12, product_code: null },
  page_size: 20,
  orders: [
    { order_id: 41, order_date: "2026-11-28", customer_id: 12, customer: "Ali Traders", city: "Karachi", lines: 3, total: "12500.00", large: true },
    { order_id: 37, order_date: "2026-11-02", customer_id: 12, customer: "Ali Traders", city: "Karachi", lines: 1, total: "450.50", large: false },
  ],
  has_more: true,
  next_cursor: "marker",
};

function render(view: OrdersOutput, loading = false): string {
  return renderToStaticMarkup(
    <OrdersTable view={view} loading={loading} status={{ message: "2 orders shown. More follow.", tone: "info" }} onMore={() => {}} />,
  );
}

describe("the orders table", () => {
  it("has a caption naming the filters and the currency, and column headers", () => {
    const html = render(VIEW);
    const title = "Orders, newest first: customer 12, from 2026-11-01, to 2026-11-30. Totals in PKR.";
    // The caption names the table for screen readers. The same words show above the scrolling box,
    // where a narrow chat can't scroll them out of view; screen readers skip that copy.
    expect(html).toContain(`<caption class="visually-hidden">${title}</caption>`);
    expect(html).toContain(`<p class="table-title" aria-hidden="true">${title}</p>`);
    expect(html).toContain('<div class="table-wrap" role="region" aria-label="Orders" tabindex="0">');
    for (const header of ["Order", "Date", "Customer", "City", "Lines", "Total"]) {
      expect(html).toMatch(new RegExp(`<th scope="col"[^>]*>${header}</th>`));
    }
  });

  it("shows one row per order, the total in the currency, and says 'large' in words", () => {
    const html = render(VIEW);
    expect(html.match(/<tr/g)).toHaveLength(3);
    expect(html).toContain('<th scope="row">41</th>');
    expect(html).toContain("PKR 12,500.00");
    expect(html).toContain("PKR 450.50");
    expect(html).toMatch(/PKR 12,500\.00[^<]*<strong>large<\/strong>/);
    expect(html.match(/<strong>large<\/strong>/g)).toHaveLength(1);
    expect(html).toContain("Large: a total of PKR 5,000.00 or more.");
  });

  it("offers more orders with a button only when more follow, kept focusable while it loads", () => {
    expect(render(VIEW)).toMatch(/<button type="button"[^>]*>Show more orders<\/button>/);
    expect(render(VIEW, true)).toMatch(/<button type="button" aria-disabled="true"[^>]*>Loading more orders…<\/button>/);
    expect(render({ ...VIEW, has_more: false, next_cursor: null })).not.toContain("<button");
  });

  it("shows a name with markup in it as text, never as markup", () => {
    const html = render({ ...VIEW, orders: [{ ...VIEW.orders[0], customer: '<img src=x onerror="alert(1)">' }] });
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain("<img");
  });

  it("says so when no orders match, with the tool's own words when it gave any", () => {
    const empty = { ...VIEW, orders: [], has_more: false, next_cursor: null };
    expect(render(empty)).toContain("No orders match these filters.");
    expect(render({ ...empty, message: "This company has no orders yet." })).toContain("This company has no orders yet.");
    expect(render(empty)).not.toContain("<table");
  });

  it("has one status line that screen readers announce", () => {
    expect(render(VIEW)).toContain('<p class="status status-info" role="status" aria-live="polite">2 orders shown. More follow.</p>');
  });
});
