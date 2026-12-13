import { describe, expect, it } from "vitest";
import {
  type OrderRow,
  type OrdersOutput,
  addPage,
  describeFilters,
  nextPageArguments,
  shownMessage,
} from "../../widgets/orders-table/paging.ts";

// The orders table's paging (FR-012, FR-013; contracts/screens-and-ci.md, "Orders table"): the next
// page is asked for with the same filters and the cursor, and joined below the orders shown.

function order(order_id: number, order_date: string, total = "100.00", large = false): OrderRow {
  return { order_id, order_date, customer_id: 12, customer: "Ali Traders", city: "Karachi", lines: 2, total, large };
}

function page(orders: OrderRow[], more: { has_more: boolean; next_cursor: string | null }): OrdersOutput {
  return {
    currency: "PKR",
    sales_threshold: "5000.00",
    filters: { from_date: "2026-01-01", to_date: null, customer_id: 12, product_code: null },
    page_size: 2,
    orders,
    ...more,
  };
}

const first = page([order(9, "2026-03-20"), order(8, "2026-03-15")], { has_more: true, next_cursor: "marker-1" });

describe("the orders table's paging", () => {
  it("asks for the next page with the same filters, the same page size and the cursor", () => {
    expect(nextPageArguments(first)).toEqual({ from_date: "2026-01-01", customer_id: 12, page_size: 2, cursor: "marker-1" });
  });

  it("joins the next page below, newest first, and keeps its has_more and cursor", () => {
    const second = page([order(7, "2026-03-15"), order(5, "2026-02-01")], { has_more: false, next_cursor: null });
    const joined = addPage(first, second);
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.view.orders.map((row) => row.order_id)).toEqual([9, 8, 7, 5]);
    expect(joined.view.has_more).toBe(false);
    expect(joined.view.next_cursor).toBeNull();
    expect(joined.view.filters).toEqual(first.filters);
  });

  it("refuses a page that repeats an order already shown, naming it", () => {
    const repeat = page([order(8, "2026-03-15"), order(7, "2026-03-14")], { has_more: false, next_cursor: null });
    expect(addPage(first, repeat)).toEqual({
      ok: false,
      message: "The next page repeated order 8, so it wasn't added. Ask for the orders again in the chat.",
    });
  });

  it("refuses a page with an order newer than the last one shown", () => {
    const newer = page([order(10, "2026-03-21")], { has_more: false, next_cursor: null });
    expect(addPage(first, newer)).toEqual({
      ok: false,
      message: "The next page wasn't older than the orders shown, so it wasn't added. Ask for the orders again in the chat.",
    });
  });

  it("says what the filters were, in words", () => {
    expect(describeFilters(first.filters)).toBe("customer 12, from 2026-01-01");
    expect(describeFilters({ from_date: null, to_date: "2026-03-31", customer_id: null, product_code: "P-03" })).toBe(
      "product P-03, to 2026-03-31",
    );
    expect(describeFilters({ from_date: null, to_date: null, customer_id: null, product_code: null })).toBe("all orders");
  });

  it("says how many orders are shown and whether more follow", () => {
    expect(shownMessage(first)).toBe("2 orders shown. More follow.");
    expect(shownMessage(page([order(1, "2026-01-01")], { has_more: false, next_cursor: null }))).toBe("1 order shown. That's all of them.");
  });
});
