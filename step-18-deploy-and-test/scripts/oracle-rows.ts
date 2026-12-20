// npm run oracle:rows:staging (and oracle:rows:production; specs/step-18-deploy-and-test/spec.md US7,
// FR-010): writes the rows that the oracle's answers are worked out from, as verification/seed-rows.csv (one line per product in an
// order) and verification/products.csv (the catalog).
//
// Plain selects from the environment's Neon branch, as its owner: no sum, count or ranking, so nothing
// here works out an answer. They are the rows of company A's seed, the orders that no one recorded
// through the server, so an order that a live check adds never reaches the files. Company B must hold the
// same seed, or one oracle couldn't serve both companies, so the script compares the two first.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskSecrets } from "../db/mask.ts";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { loadAccounts } from "./live-sign-in.ts";
import { connectAsOwner } from "./owner-url.ts";

const mode = process.argv[2];
deployedEnvironment(mode);
const FOLDER = join(import.meta.dirname, "..", "verification");

const SEED_ROWS = `
  SELECT o.order_id, o.order_date::text AS order_date, cu.name AS customer, cu.city,
         i.product_code, p.name AS product, c.name AS category, i.quantity, i.unit_price::text AS unit_price
  FROM public.orders AS o
  JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
  JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
  JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
  JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
  WHERE o.org_id = $1 AND o.created_by IS NULL
  ORDER BY o.order_date, o.order_id, i.product_code`;

const PRODUCTS = `
  SELECT p.product_code, p.name AS product, c.name AS category
  FROM public.products AS p
  JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
  WHERE p.org_id = $1
  ORDER BY p.product_code`;

/** Rows as CSV, with a field in quotes when it holds a comma, a quote or a line break. */
function csv(rows: Record<string, unknown>[]): string {
  const field = (value: unknown) => (/[",\r\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
  const [first] = rows;
  if (first === undefined) throw new Error(`Company A has no seed rows: run npm run db:seed:${mode} -- <company id>.`);
  return `${[Object.keys(first), ...rows.map((row) => Object.values(row))].map((line) => line.map(field).join(",")).join("\n")}\n`;
}

const client = await connectAsOwner();
try {
  const { a, b } = loadAccounts(mode as DeployedMode).companies;
  mkdirSync(FOLDER, { recursive: true });
  for (const [name, query] of [["seed-rows.csv", SEED_ROWS], ["products.csv", PRODUCTS]] as const) {
    const rowsOfA = (await client.query<Record<string, unknown>>(query, [a])).rows;
    const rowsOfB = (await client.query<Record<string, unknown>>(query, [b])).rows;
    if (csv(rowsOfA) !== csv(rowsOfB)) throw new Error(`Companies A and B don't hold the same rows for ${name}.`);
    writeFileSync(join(FOLDER, name), csv(rowsOfA));
    console.log(`verification/${name}: ${rowsOfA.length} rows`);
  }
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
