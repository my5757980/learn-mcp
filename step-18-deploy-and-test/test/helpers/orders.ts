import type pg from "pg";

// Orders written straight into the test database as its owner, for tests that need a company to
// change between two tool calls, or a company far bigger than the demo. Each test uses a company
// of its own (uniqueOrgId), so the shared companies never change.

// Orders written here have no creator, like the spreadsheet's: created_at is set to NULL, because
// migration 0009 lets an order have a creation time only together with the person who created it.

/**
 * Adds one order, dated `date` (YYYY-MM-DD), for the company's first customer, with the next order
 * number and no lines. Returns its number.
 */
export async function addOrder(client: pg.Client, orgId: string, date: string): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at)
     SELECT $1::text,
            coalesce((SELECT max(order_id) FROM public.orders WHERE org_id = $1::text), 0) + 1,
            $2::date,
            (SELECT min(customer_id) FROM public.customers WHERE org_id = $1::text),
            NULL
     RETURNING order_id`,
    [orgId, date],
  );
  return Number(rows[0].order_id);
}

/**
 * Fills an empty company with generated sales: 60 customers, 60 products in one category, and
 * `count` orders of one line each (quantity 1 at 100.00), three days apart from 2017-01-04. With
 * 1,100 orders that is about 109 months, so every grouping has more than 50 groups (SC-003).
 */
export async function loadManyOrders(client: pg.Client, orgId: string, count: number): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query(`INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'C-1', 'Bulk goods')`, [orgId]);
    await client.query(
      `INSERT INTO public.products (org_id, product_code, name, category_code, list_price)
       SELECT $1::text, 'P-' || n, 'Product ' || n, 'C-1', 100.00 FROM generate_series(1, 60) AS n`,
      [orgId],
    );
    await client.query(
      `INSERT INTO public.customers (org_id, customer_id, name, email, city)
       SELECT $1::text, n, 'Customer ' || n, 'customer' || n || '@example.com', 'Karachi' FROM generate_series(1, 60) AS n`,
      [orgId],
    );
    await client.query(
      `INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at)
       SELECT $1::text, n, date '2017-01-01' + n * 3, (n % 60) + 1, NULL FROM generate_series(1, $2::int) AS n`,
      [orgId, count],
    );
    await client.query(
      `INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
       SELECT $1::text, n, 'P-' || ((n % 60) + 1), 1, 100.00 FROM generate_series(1, $2::int) AS n`,
      [orgId, count],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/** The company's order numbers, newest first by date and then number, read as the owner. */
export async function orderIdsNewestFirst(client: pg.Client, orgId: string): Promise<number[]> {
  const { rows } = await client.query(
    "SELECT order_id FROM public.orders WHERE org_id = $1 ORDER BY order_date DESC, order_id DESC",
    [orgId],
  );
  return rows.map((row) => Number(row.order_id));
}
