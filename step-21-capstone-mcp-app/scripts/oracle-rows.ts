// npm run oracle:rows (specs/step-21-capstone-mcp-app/spec.md US12): writes the rows that the oracle's answers are worked
// out from, into verification/rows/, after npm run db:samples:staging has put the sample companies back.
//
// Plain selects of company A's tables on staging, as their owner: no sum, no count, and none of the views that the server
// adds up with, so nothing here works out an answer. A date is written as days ago (or days ahead), because the samples
// are worked out from today backwards and are the same on every day: an answer that was right in December is still right
// in February, once the samples are put back.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskSecrets } from "../db/mask.ts";
import { loadAccounts } from "./live-sign-in.ts";
import { connectAsOwner } from "./owner-url.ts";

const FOLDER = join(import.meta.dirname, "..", "verification", "rows");
/** The day that the samples count from, as sampleRows does (db/samples/history.ts). */
const TODAY = "(now() AT TIME ZONE 'UTC')::date";

const FILES = {
  "products.csv": `
    SELECT p.product_code, p.name AS product, c.name AS category, p.unit, trim_scale(p.reorder_level)::text AS reorder_level,
           trim_scale(p.target_level)::text AS target_level, s.name AS usual_supplier, CASE WHEN p.active THEN 'yes' ELSE 'no' END AS still_sold
    FROM public.products AS p
    LEFT JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_number = p.category_number
    LEFT JOIN public.suppliers AS s ON s.org_id = p.org_id AND s.supplier_number = p.usual_supplier
    WHERE p.org_id = $1
    ORDER BY p.product_code`,
  "movements.csv": `
    SELECT ${TODAY} - (m.recorded_at AT TIME ZONE 'UTC')::date AS days_ago, m.product_code, p.name AS product, m.reason,
           trim_scale(m.quantity)::text AS quantity, m.order_number, m.delivery_number
    FROM public.stock_movements AS m
    JOIN public.products AS p ON p.org_id = m.org_id AND p.product_code = m.product_code
    WHERE m.org_id = $1
    ORDER BY m.recorded_at, m.product_code, m.reason`,
  "suppliers.csv": `
    SELECT supplier_number, name AS supplier, delivery_days, minimum_order::text AS minimum_order, payment_days,
           CASE WHEN active THEN 'yes' ELSE 'no' END AS still_used
    FROM public.suppliers
    WHERE org_id = $1
    ORDER BY supplier_number`,
  "prices.csv": `
    SELECT s.name AS supplier, pr.product_code, p.name AS product, pr.unit_price::text AS unit_price
    FROM public.supplier_prices AS pr
    JOIN public.suppliers AS s ON s.org_id = pr.org_id AND s.supplier_number = pr.supplier_number
    JOIN public.products AS p ON p.org_id = pr.org_id AND p.product_code = pr.product_code
    WHERE pr.org_id = $1
    ORDER BY pr.supplier_number, pr.product_code`,
  "order-lines.csv": `
    SELECT l.order_number, s.name AS supplier, l.product_code, p.name AS product, trim_scale(l.quantity)::text AS quantity,
           l.unit_price::text AS unit_price
    FROM public.purchase_order_lines AS l
    JOIN public.purchase_orders AS o ON o.org_id = l.org_id AND o.order_number = l.order_number
    JOIN public.suppliers AS s ON s.org_id = o.org_id AND s.supplier_number = o.supplier_number
    JOIN public.products AS p ON p.org_id = l.org_id AND p.product_code = l.product_code
    WHERE l.org_id = $1
    ORDER BY l.order_number, l.product_code`,
  "order-events.csv": `
    SELECT order_number, event_number, status, ${TODAY} - (happened_at AT TIME ZONE 'UTC')::date AS days_ago, delivery_number,
           expected_on - ${TODAY} AS expected_in_days
    FROM public.purchase_order_events
    WHERE org_id = $1
    ORDER BY order_number, event_number`,
} as const;

/** Rows as CSV: nothing for an empty field, and quotes round one that holds a comma, a quote or a line break. */
function csv(rows: Record<string, unknown>[]): string {
  const field = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `${[Object.keys(rows[0] ?? {}), ...rows.map((row) => Object.values(row))].map((line) => line.map(field).join(",")).join("\n")}\n`;
}

const client = await connectAsOwner();
try {
  const { a } = loadAccounts("staging").companies;
  // One reading of one moment, so that midnight in between can't give two files different days.
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  mkdirSync(FOLDER, { recursive: true });
  for (const [name, query] of Object.entries(FILES)) {
    const { rows } = await client.query<Record<string, unknown>>(query, [a]);
    // The samples end yesterday, so a row from today is one that somebody recorded through the app.
    if (rows.length === 0 || rows.some((row) => Number(row.days_ago ?? 1) < 1)) {
      throw new Error(`Company A isn't as the sample makes it (${name}): run npm run db:samples:staging first.`);
    }
    writeFileSync(join(FOLDER, name), csv(rows));
    console.log(`verification/rows/${name}: ${rows.length} rows`);
  }
  await client.query("COMMIT");
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
