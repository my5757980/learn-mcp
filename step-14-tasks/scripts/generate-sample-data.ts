// Writes db/migrations/0001_staging_flat_sales.sql: the demo company's sales spreadsheet, as one
// migration (research R7). It was run once, with `node scripts/generate-sample-data.ts`, and its
// output is committed.
//
// The numbers come from a seeded generator, so the same file comes out every time. Still, it
// refuses to overwrite the file: once the migration has run on a database, a changed file would
// stop the migration runner, because the checksum it recorded would no longer match.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CATEGORIES, CUSTOMERS, DEMO_COMPANY, PERIOD, PLANTED, PRODUCTS, SIZE, emailOf } from "./sample-data-plan.ts";

const OUTPUT = "db/migrations/0001_staging_flat_sales.sql";
const SEED = 20261205;

type Product = (typeof PRODUCTS)[number];
type Customer = (typeof CUSTOMERS)[number];
type Order = { number: number; date: string; customer: Customer; lines: { product: Product; quantity: number }[] };

if (existsSync(OUTPUT)) {
  console.error(
    `${OUTPUT} already exists, so nothing was written. Never regenerate it: the runner would stop, ` +
      "because the file's checksum would change. Put any change to the data in a new migration.",
  );
  process.exit(1);
}

// --- A seeded random generator (mulberry32). Math.random can't be seeded. ---
let state = SEED;
function random(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = between(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
  let point = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < items.length; i++) {
    point -= weights[i];
    if (point < 0) return items[i];
  }
  return items[items.length - 1];
}
function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`The sample data breaks its plan: ${message}`);
}

const byCode = (code: string) => PRODUCTS.find((product) => product.code === code)!;
const byName = (name: string) => CUSTOMERS.find((customer) => customer.name === name)!;
const categoryName = (code: string) => CATEGORIES.find((category) => category.code === code)!.name;

// The plan's "kept" values must be the catalog's current ones.
check(byName(PLANTED.twoCities.name).city === PLANTED.twoCities.kept, "two cities");
check(byCode(PLANTED.twoSpellings.code).name === PLANTED.twoSpellings.kept, "two spellings");
check(byCode(PLANTED.twoCategories.code).category === PLANTED.twoCategories.kept, "two categories");
check(byCode(PLANTED.priceChange.code).price === PLANTED.priceChange.kept, "price change");

// --- Order dates: spread over the year, in order-number order, from its first day to its last. ---
const DAY = 86_400_000;
const firstDay = Date.parse(`${PERIOD.first}T00:00:00Z`);
const lastOffset = (Date.parse(`${PERIOD.last}T00:00:00Z`) - firstDay) / DAY;
const offsets = [0, lastOffset, ...Array.from({ length: SIZE.orders - 2 }, () => between(0, lastOffset))];
const dates = offsets.sort((a, b) => a - b).map((offset) => new Date(firstDay + offset * DAY).toISOString().slice(0, 10));

// --- Lines per order: one to four, adding up to exactly SIZE.lines. ---
const lineCounts: number[] = new Array(SIZE.orders).fill(SIZE.lines / SIZE.orders);
for (let move = 0; move < 300; move++) {
  const from = between(0, SIZE.orders - 1);
  const to = between(0, SIZE.orders - 1);
  if (from !== to && lineCounts[from] > 1 && lineCounts[to] < 4) {
    lineCounts[from]--;
    lineCounts[to]++;
  }
}

// --- Customers: everyone buys at least once; four buy only once; the city changer buys on both
// sides of the move. ---
const hamza = byName(PLANTED.twoCities.name);
const sana = CUSTOMERS.find((customer) => emailOf(customer.name) === PLANTED.mixedCaseEmail.email)!;
const orderIndexes = [...Array(SIZE.orders).keys()];
const customerOf: Customer[] = new Array(SIZE.orders);
for (const i of [
  ...shuffled(orderIndexes.filter((i) => dates[i] < PLANTED.twoCities.switch)).slice(0, 3),
  ...shuffled(orderIndexes.filter((i) => dates[i] >= PLANTED.twoCities.switch)).slice(0, 3),
]) {
  customerOf[i] = hamza;
}
const open = shuffled(orderIndexes.filter((i) => customerOf[i] === undefined));
const others = CUSTOMERS.filter((customer) => customer !== hamza);
others.forEach((customer, k) => {
  customerOf[open[k]] = customer;
});
const oneTimeBuyers = CUSTOMERS.slice(-4);
const regulars = CUSTOMERS.filter((customer) => !oneTimeBuyers.includes(customer));
const customerWeights = regulars.map(() => 0.5 + random() * 2.5);
for (const i of open.slice(others.length)) customerOf[i] = weightedPick(regulars, customerWeights);

// --- Products: distinct within an order, some more popular than others. The single-row product
// is placed once, afterwards. ---
const sellable = PRODUCTS.filter((product) => product.code !== PLANTED.singleRow.code);
const productWeights = sellable.map(() => 0.5 + random() * 3);
function pickProducts(count: number): Product[] {
  const chosen: Product[] = [];
  while (chosen.length < count) {
    const product = weightedPick(sellable, productWeights);
    if (!chosen.includes(product)) chosen.push(product);
  }
  return chosen;
}
const orders: Order[] = dates.map((date, i) => ({
  number: SIZE.firstOrderNumber + i,
  date,
  customer: customerOf[i],
  lines: pickProducts(lineCounts[i]).map((product) => ({ product, quantity: 1 + Math.floor(random() ** 2 * 10) })),
}));

const oneLineOrders = orders.filter((order) => order.lines.length === 1);
check(oneLineOrders.length > 0, "an order with one line");
const singleRowOrder = oneLineOrders[between(0, oneLineOrders.length - 1)];
singleRowOrder.lines[0] = { product: byCode(PLANTED.singleRow.code), quantity: 1 };

const mixedCaseOrder = orders.find((order) => order.customer === sana)!;
const listOrders = new Set(
  shuffled(orders.filter((order) => order.lines.length >= 2 && order.lines.length <= 3 && order !== mixedCaseOrder)).slice(
    0,
    PLANTED.listRows,
  ),
);

// --- Check the plan holds before writing anything. ---
const lines = orders.flatMap((order) => order.lines.map((line) => ({ ...line, date: order.date })));
check(lines.length === SIZE.lines, `${SIZE.lines} lines`);
check(new Set(orders.map((order) => order.customer)).size === CUSTOMERS.length, "every customer buys");
for (const product of PRODUCTS) check(lines.some((line) => line.product === product), `${product.code} is sold`);
check(lines.filter((line) => line.product.code === PLANTED.singleRow.code).length === 1, "the single-row product");
check(orders.filter((order) => order.customer === sana).length >= 2, "Sana Malik orders twice or more");
for (const { code, switch: on } of [PLANTED.twoSpellings, PLANTED.twoCategories, PLANTED.priceChange]) {
  const sold = lines.filter((line) => line.product.code === code);
  check(sold.some((line) => line.date < on) && sold.some((line) => line.date >= on), `${code} sold before and after ${on}`);
}

// --- What each cell said on the day of the order. ---
const at = (date: string, change: { switch: string; old: string }, current: string) => (date < change.switch ? change.old : current);
function cellsOf(order: Order) {
  return order.lines.map(({ product, quantity }) => {
    const category = product.code === PLANTED.twoCategories.code ? at(order.date, PLANTED.twoCategories, product.category) : product.category;
    return {
      code: product.code,
      name: product.code === PLANTED.twoSpellings.code ? at(order.date, PLANTED.twoSpellings, product.name) : product.name,
      categoryCode: category,
      categoryName: categoryName(category),
      price: product.code === PLANTED.priceChange.code ? at(order.date, PLANTED.priceChange, product.price) : product.price,
      quantity: String(quantity),
    };
  });
}

const literal = (value: string | number) => (typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`);
const rows: string[] = [];
for (const order of orders) {
  const cells = cellsOf(order);
  const city = order.customer === hamza ? at(order.date, PLANTED.twoCities, hamza.city) : order.customer.city;
  const email = order === mixedCaseOrder ? PLANTED.mixedCaseEmail.written : emailOf(order.customer.name);
  // A list row holds the whole order in one row, its lists in step.
  for (const group of listOrders.has(order) ? [cells] : cells.map((cell) => [cell])) {
    const join = (pick: (cell: (typeof cells)[number]) => string) => group.map(pick).join("; ");
    const values = [
      DEMO_COMPANY,
      rows.length + 1,
      order.number,
      order.date,
      order.customer.name,
      email,
      city,
      join((cell) => cell.code),
      join((cell) => cell.name),
      join((cell) => cell.categoryCode),
      join((cell) => cell.categoryName),
      join((cell) => cell.price),
      join((cell) => cell.quantity),
    ];
    rows.push(`  (${values.map(literal).join(", ")})`);
  }
}

const sql = `-- 0001_staging_flat_sales.sql: Stockroom's sales spreadsheet, loaded as it arrived.
--
-- One row per order line, for the demo company ${DEMO_COMPANY}, from ${PERIOD.first} to ${PERIOD.last}.
-- A product cell can hold a list, such as 'P-03; P-11', which breaks first normal form on
-- purpose: migration 0002 splits the lists. The other problems planted in it (a customer with two
-- cities, a product spelled two ways, a product under two categories, a price change, a product
-- sold only once, an email written with capitals) are listed in scripts/sample-data-plan.ts.
--
-- Every name and email is made up. The emails use example.com, a domain reserved for examples.
--
-- Written once by scripts/generate-sample-data.ts (seed ${SEED}). Never edit or regenerate this
-- file: the migration runner keeps its checksum, and stops if the file changes.

CREATE SCHEMA staging;

CREATE TABLE staging.flat_sales (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  row_no integer NOT NULL,
  order_number integer NOT NULL,
  order_date date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  -- The last six columns are text because one cell can hold a list, separated by '; '.
  product_code text NOT NULL,
  product_name text NOT NULL,
  category_code text NOT NULL,
  category_name text NOT NULL,
  unit_price text NOT NULL,
  quantity text NOT NULL,
  PRIMARY KEY (org_id, row_no)
);

INSERT INTO staging.flat_sales
  (org_id, row_no, order_number, order_date, customer_name, customer_email, customer_city,
   product_code, product_name, category_code, category_name, unit_price, quantity)
VALUES
${rows.join(",\n")};
`;

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, sql);

const soldBefore = (code: string, on: string) => lines.filter((line) => line.product.code === code && line.date < on).length;
const soldFrom = (code: string, on: string) => lines.filter((line) => line.product.code === code && line.date >= on).length;
const hamzaLines = (before: boolean) =>
  orders
    .filter((order) => order.customer === hamza && order.date < PLANTED.twoCities.switch === before)
    .reduce((sum, order) => sum + order.lines.length, 0);
console.log(`Wrote ${OUTPUT}:`);
console.log(`  ${orders.length} orders, ${lines.length} order lines, ${rows.length} spreadsheet rows`);
console.log(`  ${CUSTOMERS.length} customers, ${PRODUCTS.length} products sold, ${CATEGORIES.length} categories`);
console.log("Planted problems:");
const { twoCities, twoSpellings, twoCategories, priceChange } = PLANTED;
console.log(`  ${twoCities.name}: ${twoCities.old} on ${hamzaLines(true)} lines, then ${twoCities.kept} from ${twoCities.switch} on ${hamzaLines(false)}`);
console.log(`  ${twoSpellings.code}: "${twoSpellings.old}" on ${soldBefore(twoSpellings.code, twoSpellings.switch)} lines, then "${twoSpellings.kept}" on ${soldFrom(twoSpellings.code, twoSpellings.switch)}`);
console.log(`  ${twoCategories.code}: ${twoCategories.old} on ${soldBefore(twoCategories.code, twoCategories.switch)} lines, then ${twoCategories.kept} on ${soldFrom(twoCategories.code, twoCategories.switch)}`);
console.log(`  ${priceChange.code}: ${priceChange.old} on ${soldBefore(priceChange.code, priceChange.switch)} lines, then ${priceChange.kept} on ${soldFrom(priceChange.code, priceChange.switch)}`);
console.log(`  ${PLANTED.singleRow.code}: one row only, order ${singleRowOrder.number}`);
console.log(`  ${PLANTED.mixedCaseEmail.written}: order ${mixedCaseOrder.number}`);
console.log(`  lists in one cell: orders ${[...listOrders].map((order) => order.number).sort((a, b) => a - b).join(", ")}`);
