import { counted } from "../shared/format";

// The orders table's paging (FR-012, FR-013; contracts/screens-and-ci.md, "Orders table"). Pure
// functions, so test/widgets/paging.test.ts checks them in Node. list_orders pages by keyset with a
// marker bound to the company and the filters, so the next page is asked for with the very filters
// the first page echoed back, and joined below the orders already shown.

/** One order, as list_orders gives it. */
export interface OrderRow {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  lines: number;
  total: string;
  large: boolean;
}

/** list_orders' structured result: the part the table reads (test/helpers/screen-types.ts checks it). */
export interface OrdersOutput {
  currency: string;
  sales_threshold: string | null;
  filters: { from_date: string | null; to_date: string | null; customer_id: number | null; product_code: string | null };
  page_size: number;
  orders: OrderRow[];
  has_more: boolean;
  next_cursor: string | null;
  message?: string;
}

/** The arguments for the next page: the filters the first page used, its page size, and the cursor. */
export function nextPageArguments(view: OrdersOutput): Record<string, unknown> {
  const args: Record<string, unknown> = { page_size: view.page_size };
  for (const [name, value] of Object.entries(view.filters)) if (value !== null) args[name] = value;
  if (view.next_cursor !== null) args.cursor = view.next_cursor;
  return args;
}

/** True when `a` comes after `b` in the table's order: an older date, or the same date and a lower number. */
function olderThan(a: OrderRow, b: OrderRow): boolean {
  return a.order_date < b.order_date || (a.order_date === b.order_date && a.order_id < b.order_id);
}

/**
 * Adds the next page below the orders shown. A page that repeats an order or isn't older than the
 * last one shown is refused rather than shown, since the table would then be wrong.
 */
export function addPage(
  view: OrdersOutput,
  next: OrdersOutput,
): { ok: true; view: OrdersOutput } | { ok: false; message: string } {
  const shown = new Set(view.orders.map((row) => row.order_id));
  const repeated = next.orders.find((row) => shown.has(row.order_id));
  if (repeated !== undefined) {
    return {
      ok: false,
      message: `The next page repeated order ${repeated.order_id}, so it wasn't added. Ask for the orders again in the chat.`,
    };
  }
  const last = view.orders.at(-1);
  const firstNext = next.orders[0];
  if (last !== undefined && firstNext !== undefined && !olderThan(firstNext, last)) {
    return {
      ok: false,
      message: "The next page wasn't older than the orders shown, so it wasn't added. Ask for the orders again in the chat.",
    };
  }
  return { ok: true, view: { ...next, orders: [...view.orders, ...next.orders] } };
}

/** The filters in words, for the table's caption. */
export function describeFilters(filters: OrdersOutput["filters"]): string {
  const parts = [
    filters.customer_id === null ? undefined : `customer ${filters.customer_id}`,
    filters.product_code === null ? undefined : `product ${filters.product_code}`,
    filters.from_date === null ? undefined : `from ${filters.from_date}`,
    filters.to_date === null ? undefined : `to ${filters.to_date}`,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? "all orders" : parts.join(", ");
}

/** The status line after a page arrives. */
export function shownMessage(view: OrdersOutput): string {
  return `${counted(view.orders.length, "order", "orders")} shown. ${view.has_more ? "More follow." : "That's all of them."}`;
}
