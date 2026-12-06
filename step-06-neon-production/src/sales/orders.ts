// Orders: list_orders' query (FR-010 to FR-012, research R10; contracts/mcp-tools.md).
//
// Keyset paging, newest first: ORDER BY order_date DESC, order_id DESC, and after a marker only the
// orders that sort after its position, (order_date, order_id) < (the marker's date and number). A
// new order is dated today, so it sorts before every page already served, and the pages that follow
// neither repeat nor skip an order (SC-001). Paging by offset would do both.
//
// Each filter goes in as a value that may be null, so one fixed statement serves every mix of
// filters, and no SQL is ever put together from input. $1 is always the caller's company
// (src/sales/db.ts adds it).
import { type TenantDb, sql } from "./db";
import { COMPANY_DATES } from "./questions";

/** A product code, such as P-01: the input schemas and the catalog use the same rule. */
export const PRODUCT_CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/** The largest customer number, as Postgres stores it (integer). */
export const MAX_CUSTOMER_ID = 2_147_483_647;

/** list_orders' filters. Each is optional, and both ends of the date range are included. */
export interface OrderFilters {
  from_date?: string;
  to_date?: string;
  customer_id?: number;
  product_code?: string;
}

/** Where a page ended: the last order's date and number. The page marker carries it. */
export interface OrderPosition {
  order_date: string;
  order_id: number;
}

/** An order as list_orders shows it. There is no email address in it (FR-014). */
export type OrderRow = {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  lines: number;
  total: string;
};

/** One page of orders: at most the page size, whether more follow, and where the page ended. */
export interface OrdersPage {
  orders: OrderRow[];
  hasMore: boolean;
  last?: OrderPosition;
  /** Why the page is empty: no orders match, or the company has none. */
  message?: string;
}

/**
 * $2 and $3 the date range, $4 the customer, $5 the product, $6 and $7 the position after which the
 * page starts, $8 the page size plus one. A product filter keeps the orders that contain the
 * product, and the lateral subquery still adds up every line of each order kept. The subquery runs
 * only for the rows the page returns, so the index on (org_id, order_date DESC, order_id DESC)
 * serves the order and the limit.
 */
export const LIST_ORDERS = sql`
  SELECT o.order_id, to_char(o.order_date, 'YYYY-MM-DD') AS order_date, o.customer_id,
         cu.name AS customer, cu.city, t.lines, t.total
  FROM public.orders AS o
  JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS lines,
           coalesce(sum(i.quantity * i.unit_price), 0)::numeric(14, 2)::text AS total
    FROM public.order_items AS i
    WHERE i.org_id = o.org_id AND i.order_id = o.order_id
  ) AS t
  WHERE o.org_id = $1
    AND ($2::date IS NULL OR o.order_date >= $2::date)
    AND ($3::date IS NULL OR o.order_date <= $3::date)
    AND ($4::int IS NULL OR o.customer_id = $4::int)
    AND ($5::text IS NULL OR EXISTS (
      SELECT 1 FROM public.order_items AS f
      WHERE f.org_id = o.org_id AND f.order_id = o.order_id AND f.product_code = $5::text))
    AND ($6::date IS NULL OR (o.order_date, o.order_id) < ($6::date, $7::int))
  ORDER BY o.order_date DESC, o.order_id DESC
  LIMIT $8`;

export const NO_ORDERS_YET = "This company has no orders yet.";

/**
 * One page of the company's orders, newest first, starting after `after` when a marker gave one.
 * It fetches one row more than the page size, to know whether more follow. Exported for the query
 * check (T056).
 */
export async function listOrders(
  db: TenantDb,
  filters: OrderFilters,
  pageSize: number,
  after?: OrderPosition,
): Promise<OrdersPage> {
  const rows = await db.query<OrderRow>(
    LIST_ORDERS,
    filters.from_date ?? null,
    filters.to_date ?? null,
    filters.customer_id ?? null,
    filters.product_code ?? null,
    after?.order_date ?? null,
    after?.order_id ?? null,
    pageSize + 1,
  );
  const orders = rows.slice(0, pageSize);
  const last = orders.at(-1);
  if (last !== undefined) {
    return { orders, hasMore: rows.length > pageSize, last: { order_date: last.order_date, order_id: last.order_id } };
  }
  // Nothing on this page: say why, from the company's own first and last order dates. Another
  // company's customer or product gives the same answer as one that doesn't exist (FR-019).
  const [range] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);
  const message =
    range.first_order === null
      ? NO_ORDERS_YET
      : `No orders match these filters. This company's orders run from ${range.first_order} to ${range.last_order}.`;
  return { orders, hasMore: false, message };
}

// Recording an order: create_order (FR-015 to FR-019, research R8 and R12; plan.md, "Recording an
// order"). One write transaction in forTenant: the company's lock, the customer, the products, the
// next number, the order, then its lines at the catalog price. If anything fails, the transaction
// rolls back and nothing is saved.

/**
 * The company's lock for order numbers, held until the transaction ends (research R8). Its first
 * key, 6, stands for orders; its second is the company. It needs no right on any table.
 */
export const LOCK_ORDER_NUMBERS = sql`SELECT pg_advisory_xact_lock(6, hashtext($1))`;

/** $2 the customer number. */
export const FIND_CUSTOMER = sql`
  SELECT customer_id, name AS customer, city FROM public.customers WHERE org_id = $1 AND customer_id = $2`;

/** Whether the company has any customer at all, for the "not found" message. */
export const ANY_CUSTOMER = sql`SELECT EXISTS (SELECT 1 FROM public.customers WHERE org_id = $1) AS found`;

/** $2 the product codes, as an array. */
export const FIND_PRODUCTS = sql`
  SELECT product_code FROM public.products WHERE org_id = $1 AND product_code = ANY($2::text[])`;

/** The next order number, read under the lock. */
export const NEXT_ORDER_NUMBER = sql`
  SELECT coalesce(max(order_id), 0) + 1 AS order_id FROM public.orders WHERE org_id = $1`;

/** $2 the number, $3 the date, $4 the customer, $5 who recorded it. created_at comes from its default. */
export const INSERT_ORDER = sql`
  INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_by)
  VALUES ($1, $2, $3::date, $4, $5)
  RETURNING to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

/**
 * $2 the order number, $3 the product codes and $4 the quantities, as two arrays in the order given.
 * Each line's price is copied from products.list_price by the INSERT itself, so the price paid is
 * the catalog price at the moment the order is saved, and no price ever comes from the caller.
 */
export const INSERT_LINES = sql`
  WITH given AS (
    SELECT g.product_code, g.quantity, g.position
    FROM unnest($3::text[], $4::int[]) WITH ORDINALITY AS g (product_code, quantity, position)
  ), saved AS (
    INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
    SELECT p.org_id, $2, p.product_code, given.quantity, p.list_price
    FROM given
    JOIN public.products AS p ON p.org_id = $1 AND p.product_code = given.product_code
    RETURNING product_code, quantity, unit_price
  )
  SELECT s.product_code, p.name AS product, s.quantity, s.unit_price::text AS unit_price,
         (s.quantity * s.unit_price)::numeric(14, 2)::text AS line_total,
         (sum(s.quantity * s.unit_price) OVER ())::numeric(14, 2)::text AS total
  FROM saved AS s
  JOIN given ON given.product_code = s.product_code
  JOIN public.products AS p ON p.org_id = $1 AND p.product_code = s.product_code
  ORDER BY given.position`;

/** One line of a new order, as create_order takes it. */
export type NewOrderLine = { product_code: string; quantity: number };

/** A saved order, as create_order returns it. Who recorded it is stored, not returned. */
export type CreatedOrder = {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  currency: "PKR";
  lines: { product_code: string; product: string; quantity: number; unit_price: string; line_total: string }[];
  total: string;
  created_at: string;
};

/**
 * A customer number or product codes the company doesn't have. The message is built only from the
 * numbers and codes the caller gave, so a row that belongs to another company and a row that
 * exists nowhere get exactly the same words (FR-019, research R12).
 */
export class NotFoundError extends Error {
  override name = "NotFoundError";

  constructor(missing: { customerId?: number; noCustomers: boolean; productCodes: string[] }) {
    const parts: string[] = [];
    if (missing.customerId !== undefined) {
      parts.push(`customer_id: no customer with number ${missing.customerId} was found. Use a customer number from list_orders.`);
      if (missing.noCustomers) parts.push("This company has no customers yet.");
    }
    const codes = missing.productCodes;
    if (codes.length > 0) {
      const named =
        codes.length === 1
          ? `no product with code ${codes[0]} was found`
          : `no products with codes ${codes.slice(0, -1).join(", ")} and ${codes.at(-1)} were found`;
      parts.push(
        `lines: ${named}. Use product codes from get_sales_summary (by product) or answer_business_question (unsold_products).`,
      );
    }
    super(parts.join(" "));
  }
}

/**
 * Records one order for the company of `db`, which must be in write mode, for the person `userId`.
 * The steps follow plan.md: lock, customer, products, next number, order, lines. Exported for the
 * tests; the lookups above are exported for the query check (T056).
 */
export async function createOrder(
  db: TenantDb,
  userId: string,
  input: { customer_id: number; lines: NewOrderLine[]; order_date: string },
): Promise<CreatedOrder> {
  // 1. Orders for one company take their numbers one at a time.
  await db.query(LOCK_ORDER_NUMBERS);

  // 2 and 3. The customer and every product. Both lookups always run, so one answer can name
  // everything that is missing, and both cases of "not found" run the same queries.
  const [customer] = await db.query<{ customer_id: number; customer: string; city: string }>(FIND_CUSTOMER, input.customer_id);
  const codes = input.lines.map((line) => line.product_code);
  const found = new Set((await db.query<{ product_code: string }>(FIND_PRODUCTS, codes)).map((row) => row.product_code));
  const missingCodes = codes.filter((code) => !found.has(code));
  if (customer === undefined || missingCodes.length > 0) {
    const noCustomers = customer === undefined && !(await db.query<{ found: boolean }>(ANY_CUSTOMER))[0].found;
    throw new NotFoundError({
      customerId: customer === undefined ? input.customer_id : undefined,
      noCustomers,
      productCodes: missingCodes,
    });
  }

  // 4 to 6. The next number, the order with who recorded it, and its lines at catalog prices.
  const [{ order_id }] = await db.query<{ order_id: number }>(NEXT_ORDER_NUMBER);
  const [{ created_at }] = await db.query<{ created_at: string }>(
    INSERT_ORDER,
    order_id,
    input.order_date,
    customer.customer_id,
    userId,
  );
  const lines = await db.query<CreatedOrder["lines"][number] & { total: string }>(
    INSERT_LINES,
    order_id,
    codes,
    input.lines.map((line) => line.quantity),
  );
  return {
    order_id,
    order_date: input.order_date,
    customer_id: customer.customer_id,
    customer: customer.customer,
    city: customer.city,
    currency: "PKR",
    lines: lines.map(({ product_code, product, quantity, unit_price, line_total }) => ({
      product_code,
      product,
      quantity,
      unit_price,
      line_total,
    })),
    total: lines[0].total,
    created_at,
  };
}
