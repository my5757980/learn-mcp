// compare_designs (FR-017, research R12): one question on the original flat spreadsheet and on the
// normalized tables, where the two answers differ, and which planted problem causes each
// difference.
//
// The flat side works like a spreadsheet pivot: it groups by the text as written (a customer's
// name and city, a product's name, a category's name), and it can't read a cell that holds several
// values, so it skips those rows and counts them. The normalized side reuses the question's own
// query from src/sales/questions.ts. The reasons come from staging.resolved_conflicts, the log the
// migrations wrote, so every difference is explained from the data, not guessed.
import { type FixedSql, type TenantDb, sql } from "./db";
import { resolvePeriod } from "./periods";
import { COMPANY_DATES, columnsOf, runQuestion } from "./questions";

export const COMPARABLE = [
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "revenue_by_city",
  "unsold_products",
] as const;
export type Comparable = (typeof COMPARABLE)[number];

type Cell = string | number;
type Row = Record<string, Cell>;

export interface Comparison {
  question: Comparable;
  period: { from_month: string | null; to_month: string | null };
  currency: "PKR";
  flat: { columns: string[]; rows: Row[]; rows_skipped: number };
  normalized: { columns: string[]; rows: Row[] };
  differences: { key: string; flat: string | null; normalized: string | null; reason: string }[];
  anomalies: { kind: "update" | "insert" | "delete" | "first_normal_form"; entity: string; detail: string }[];
  explanation: string;
  /** Which lists show only their first rows, and how to see the rest. */
  message?: string;
}

/** The most rows of each kind an answer carries (FR-020). */
const MAX_ROWS = 20;
/** The most rows each side reads for the comparison, far above any list in this step. */
const LIST_LIMIT = 500;

// Each sums only the rows whose quantity and price cells hold one value, as a spreadsheet sum would.
// LIMIT 500 is far above any real list here; it only keeps a broken import from flooding the answer.
// total_rows counts the answer's rows before LIMIT, so a cut answer is reported, as on the normalized side.
const FLAT_QUERIES: Record<Exclude<Comparable, "unsold_products">, FixedSql> = {
  monthly_revenue: sql`
    SELECT to_char(f.order_date, 'YYYY-MM') AS month,
           sum(trim(f.quantity)::int * trim(f.unit_price)::numeric)::numeric(14, 2)::text AS revenue,
           count(DISTINCT f.order_number)::int AS orders,
           sum(trim(f.quantity)::int)::int AS units,
           (count(*) OVER ())::int AS total_rows
    FROM staging.flat_sales AS f
    WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
      AND strpos(f.quantity, ';') = 0 AND strpos(f.unit_price, ';') = 0
    GROUP BY to_char(f.order_date, 'YYYY-MM')
    ORDER BY month
    LIMIT 500`,
  top_products: sql`
    SELECT f.product_name AS product,
           sum(trim(f.quantity)::int * trim(f.unit_price)::numeric)::numeric(14, 2)::text AS revenue,
           sum(trim(f.quantity)::int)::int AS units,
           (count(*) OVER ())::int AS total_rows
    FROM staging.flat_sales AS f
    WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
      AND strpos(f.quantity, ';') = 0 AND strpos(f.unit_price, ';') = 0
    GROUP BY f.product_name
    ORDER BY sum(trim(f.quantity)::int * trim(f.unit_price)::numeric) DESC, f.product_name
    LIMIT 500`,
  best_customers: sql`
    SELECT f.customer_name AS customer, f.customer_city AS city,
           sum(trim(f.quantity)::int * trim(f.unit_price)::numeric)::numeric(14, 2)::text AS spent,
           count(DISTINCT f.order_number)::int AS orders,
           (count(*) OVER ())::int AS total_rows
    FROM staging.flat_sales AS f
    WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
      AND strpos(f.quantity, ';') = 0 AND strpos(f.unit_price, ';') = 0
    GROUP BY f.customer_name, f.customer_city
    ORDER BY sum(trim(f.quantity)::int * trim(f.unit_price)::numeric) DESC, f.customer_name, f.customer_city
    LIMIT 500`,
  revenue_by_category: sql`
    SELECT f.category_name AS category,
           sum(trim(f.quantity)::int * trim(f.unit_price)::numeric)::numeric(14, 2)::text AS revenue,
           (count(*) OVER ())::int AS total_rows
    FROM staging.flat_sales AS f
    WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
      AND strpos(f.quantity, ';') = 0 AND strpos(f.unit_price, ';') = 0
    GROUP BY f.category_name
    ORDER BY sum(trim(f.quantity)::int * trim(f.unit_price)::numeric) DESC, f.category_name
    LIMIT 500`,
  revenue_by_city: sql`
    SELECT f.customer_city AS city,
           sum(trim(f.quantity)::int * trim(f.unit_price)::numeric)::numeric(14, 2)::text AS revenue,
           count(DISTINCT f.customer_name)::int AS customers,
           (count(*) OVER ())::int AS total_rows
    FROM staging.flat_sales AS f
    WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
      AND strpos(f.quantity, ';') = 0 AND strpos(f.unit_price, ';') = 0
    GROUP BY f.customer_city
    ORDER BY sum(trim(f.quantity)::int * trim(f.unit_price)::numeric) DESC, f.customer_city
    LIMIT 500`,
};

/**
 * The rows a spreadsheet sum can't read, because a quantity or price cell holds several values.
 * `total` counts them all, before LIMIT.
 */
const SKIPPED_ROWS = sql`
  SELECT f.row_no, to_char(f.order_date, 'YYYY-MM') AS month, f.customer_name AS customer, f.customer_city AS city,
         f.product_name AS products, f.category_name AS categories, (count(*) OVER ())::int AS total
  FROM staging.flat_sales AS f
  WHERE f.org_id = $1 AND f.order_date >= $2 AND f.order_date < $3
    AND (strpos(f.quantity, ';') > 0 OR strpos(f.unit_price, ';') > 0)
  ORDER BY f.row_no
  LIMIT 500`;

const FLAT_ROW_COUNT = sql`SELECT count(*)::int AS n FROM staging.flat_sales WHERE org_id = $1`;

// The conflict log, with names instead of keys. A customer's key is their email, which must never
// reach an answer (FR-023), so it is only used to join, never selected.
const CONFLICTS = sql`
  SELECT r.entity, r.field, r.kept_value, r.replaced_value, r.rows_affected,
         coalesce(cu.name, p.name, c.name, '(unnamed)') AS name,
         CASE WHEN r.entity = 'customer' THEN NULL ELSE r.entity_key END AS code,
         kc.name AS kept_category, rc.name AS replaced_category
  FROM staging.resolved_conflicts AS r
  LEFT JOIN public.customers AS cu ON r.entity = 'customer' AND cu.org_id = r.org_id AND cu.email = r.entity_key
  LEFT JOIN public.products AS p ON r.entity = 'product' AND p.org_id = r.org_id AND p.product_code = r.entity_key
  LEFT JOIN public.categories AS c ON r.entity = 'category' AND c.org_id = r.org_id AND c.category_code = r.entity_key
  LEFT JOIN public.categories AS kc ON r.field = 'category_code' AND kc.org_id = r.org_id AND kc.category_code = r.kept_value
  LEFT JOIN public.categories AS rc ON r.field = 'category_code' AND rc.org_id = r.org_id AND rc.category_code = r.replaced_value
  WHERE r.org_id = $1
  ORDER BY r.entity, r.field, name, r.replaced_value
  LIMIT 500`;

/** How many order lines each product has in the whole spreadsheet, for unsold_products. */
const PRODUCT_LINES = sql`
  SELECT s.product_code, coalesce(p.name, '(unnamed)') AS product, count(*)::int AS lines, min(s.source_row)::int AS first_row
  FROM staging.sales_1nf AS s
  LEFT JOIN public.products AS p ON p.org_id = s.org_id AND p.product_code = s.product_code
  WHERE s.org_id = $1
  GROUP BY s.product_code, p.name
  ORDER BY s.product_code
  LIMIT 500`;

// Row shapes are type aliases, not interfaces: db.query wants a Record, and only an alias fits one.
type Conflict = {
  entity: "customer" | "product" | "category";
  field: string;
  kept_value: string;
  replaced_value: string;
  rows_affected: number;
  name: string;
  code: string | null;
  kept_category: string | null;
  replaced_category: string | null;
};

type SkippedRow = {
  row_no: number;
  month: string;
  customer: string;
  city: string;
  products: string;
  categories: string;
  total: number;
};

type ProductLines = {
  product_code: string;
  product: string;
  lines: number;
  first_row: number;
};

/** A sentence that explains the difference for every key it applies to. */
interface Reason {
  applies: (key: string) => boolean;
  text: string;
}

const split = (cell: string) => [...new Set(cell.split(";").map((part) => part.trim()))];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A stored value (a name, a city, a code) inside one of the sentences below. JSON quoting escapes
 * quotes and line breaks, so a value can never break out of its quotes and pose as the server's
 * own words: the same rule as asData in src/tools/results.ts (book lesson 17.7).
 */
const quoted = (value: string | number | null) => JSON.stringify(String(value));

/** How each question names a row, what it measures, and which of its keys a skipped row touches. */
const SIDES: Record<Comparable, { flatColumns: string[]; key: (row: Row) => string; measure: string; skippedKeys: (row: SkippedRow) => string[] }> = {
  monthly_revenue: { flatColumns: ["month", "revenue", "orders", "units"], key: (row) => String(row.month), measure: "revenue", skippedKeys: (row) => [row.month] },
  top_products: { flatColumns: ["product", "revenue", "units"], key: (row) => String(row.product), measure: "revenue", skippedKeys: (row) => split(row.products) },
  best_customers: {
    flatColumns: ["customer", "city", "spent", "orders"],
    key: (row) => `${row.customer} (${row.city})`,
    measure: "spent",
    skippedKeys: (row) => [`${row.customer} (${row.city})`],
  },
  revenue_by_category: { flatColumns: ["category", "revenue"], key: (row) => String(row.category), measure: "revenue", skippedKeys: (row) => split(row.categories) },
  revenue_by_city: { flatColumns: ["city", "revenue", "customers"], key: (row) => String(row.city), measure: "revenue", skippedKeys: (row) => [row.city] },
  unsold_products: { flatColumns: [], key: (row) => `${row.product} (${row.product_code})`, measure: "list_price", skippedKeys: () => [] },
};

const EXPLANATIONS: Record<Comparable, string> = {
  monthly_revenue:
    "A spreadsheet sum reads only cells with one value, so a month with rows that hold several products in one cell comes out too low. The normalized design splits those cells into one row per product (first normal form), so every line counts.",
  top_products:
    "In the spreadsheet, a product's name is repeated on every row, so a change of spelling splits its sales across two names, and rows with several products in one cell are skipped. The normalized design stores each product's name once, in products, and counts every line under its product code.",
  best_customers:
    "In the spreadsheet, a customer's city is repeated on every row, so a customer who moved shows up twice, once per city, and rows with several products in one cell are skipped. The normalized design keeps one row per customer, so all their orders count together.",
  revenue_by_category:
    "In the spreadsheet, a product's category is written on every row, so a product that changed category splits its sales between two categories. The normalized design stores the category once per product, so all its sales count under its current category.",
  revenue_by_city:
    "In the spreadsheet, each row repeats the customer's city, so a customer who moved counts in both cities. The normalized design stores the city once per customer, so all their orders count under the city of their latest order.",
  unsold_products:
    "The flat design can't record a product without a sale: every row is an order line, so a product that never sold has no row at all (an insert anomaly), and deleting a product's only order erases the product too (a delete anomaly). The normalized design keeps the catalog in products, apart from the sales, so it can list them.",
};

export const NO_FLAT_ROWS =
  "This company has no rows in the original spreadsheet (staging.flat_sales), so there is nothing to compare. (A new company gets the demo data, spreadsheet included, with npm run db:seed.)";

/** Compares one question on the flat spreadsheet and the normalized tables, for the company of `db`. */
export async function compareDesigns(
  db: TenantDb,
  input: { question: Comparable; from_month?: string; to_month?: string },
): Promise<Comparison> {
  const { question } = input;
  const side = SIDES[question];
  const [range] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);
  const [flatCount] = await db.query<{ n: number }>(FLAT_ROW_COUNT);
  const period =
    range.first_order === null || range.last_order === null
      ? null
      : resolvePeriod(input, { firstMonth: range.first_order.slice(0, 7), lastMonth: range.last_order.slice(0, 7) });
  // The comparison reads up to LIST_LIMIT rows a side, not the 20 or 24 the question lists on its
  // own, so it sees every row, and each list then shows its first MAX_ROWS. A side cut even at
  // LIST_LIMIT (total_rows above the rows found) can't prove a key absent, on either side.
  const { rows: normalized, found } = period === null ? { rows: [], found: [] } : await runQuestion(db, question, period, LIST_LIMIT);
  const cut = { flat: false, normalized: found.length > 0 && Number(found[0].total_rows) > found.length };
  const result: Comparison = {
    question,
    period: { from_month: period?.fromMonth ?? null, to_month: period?.toMonth ?? null },
    currency: "PKR",
    flat: { columns: side.flatColumns, rows: [], rows_skipped: 0 },
    normalized: { columns: columnsOf(question), rows: normalized.slice(0, MAX_ROWS) },
    differences: [],
    anomalies: [],
    explanation: NO_FLAT_ROWS,
  };
  if (period === null || flatCount.n === 0) return result;

  let flat: Row[] = [];
  let differences: Comparison["differences"];
  let anomalies: Comparison["anomalies"];
  if (question === "unsold_products") {
    const lines = await db.query<ProductLines>(PRODUCT_LINES);
    const story = unsoldStory(normalized, lines);
    differences = differencesBetween(question, [], normalized, cut, story.reasons);
    anomalies = story.anomalies;
    result.explanation = EXPLANATIONS.unsold_products;
  } else {
    const read = await db.query<Row>(FLAT_QUERIES[question], period.firstDay, period.dayAfter);
    cut.flat = read.length > 0 && Number(read[0].total_rows) > read.length;
    // total_rows is only for the check above, so it never reaches the answer.
    flat = read.map((row) => {
      const copy = { ...row };
      delete copy.total_rows;
      return copy;
    });
    const skipped = await db.query<SkippedRow>(SKIPPED_ROWS, period.firstDay, period.dayAfter);
    const skippedTotal = skipped.length === 0 ? 0 : Number(skipped[0].total);
    const conflicts = relevantConflicts(question, await db.query<Conflict>(CONFLICTS));
    result.flat = { columns: side.flatColumns, rows: flat.slice(0, MAX_ROWS), rows_skipped: skippedTotal };
    differences = differencesBetween(question, flat, normalized, cut, reasonsFor(question, skipped, conflicts));
    anomalies = anomaliesFor(skipped, skippedTotal, conflicts);
    result.explanation =
      flat.length === 0 && normalized.length === 0
        ? `No sales in this period, so there is nothing to compare. This company's orders run from ${range.first_order} to ${range.last_order}.`
        : EXPLANATIONS[question];
  }
  result.differences = differences.slice(0, MAX_ROWS);
  result.anomalies = anomalies.slice(0, MAX_ROWS);
  const sizes: [string, number][] = [
    ["the spreadsheet answer", flat.length],
    ["the normalized answer", normalized.length],
    ["the differences", differences.length],
    ["the anomalies", anomalies.length],
  ];
  const message = cutMessage(sizes, cut);
  if (message !== undefined) result.message = message;
  return result;
}

/**
 * Says which lists show only their first MAX_ROWS rows, and which side was cut at LIST_LIMIT.
 * Undefined when every list is whole.
 */
function cutMessage(sizes: [string, number][], over: { flat: boolean; normalized: boolean }): string | undefined {
  const cut = sizes.filter(([, size]) => size > MAX_ROWS).map(([list, size]) => `${list} (${MAX_ROWS} of ${size})`);
  const sentences: string[] = [];
  if (cut.length > 0) sentences.push(`These lists show only their first ${MAX_ROWS} rows: ${cut.join(", ")}.`);
  if (over.flat) sentences.push(`The spreadsheet answer has more than ${LIST_LIMIT} rows, so no difference past them is listed.`);
  if (over.normalized) sentences.push(`The normalized answer has more than ${LIST_LIMIT} rows, so no difference past them is listed.`);
  if (!over.flat && !over.normalized && cut.length > 0) sentences.push("Every row was compared; only the lists are shortened.");
  if (sentences.length === 0) return undefined;
  return [...sentences, "Narrow the period with from_month and to_month to see the rest."].join(" ");
}

/** The conflicts that change a question's answer. A conflict changes no monthly total. */
function relevantConflicts(question: Comparable, conflicts: Conflict[]): Conflict[] {
  const affects: Record<Comparable, (conflict: Conflict) => boolean> = {
    monthly_revenue: () => false,
    top_products: (c) => c.entity === "product" && c.field === "name",
    best_customers: (c) => c.entity === "customer",
    revenue_by_category: (c) => (c.entity === "product" && c.field === "category_code") || c.entity === "category",
    revenue_by_city: (c) => c.entity === "customer" && c.field === "city",
    unsold_products: () => false,
  };
  return conflicts.filter(affects[question]);
}

/** Every key whose measure differs between the two sides, with the reasons behind it. */
function differencesBetween(
  question: Comparable,
  flat: Row[],
  normalized: Row[],
  cut: { flat: boolean; normalized: boolean },
  reasons: Reason[],
) {
  const side = SIDES[question];
  const flatValues = new Map(flat.map((row) => [side.key(row), String(row[side.measure])]));
  const normalizedValues = new Map(normalized.map((row) => [side.key(row), String(row[side.measure])]));
  const keys = [...new Set([...flatValues.keys(), ...normalizedValues.keys()])].sort();
  return keys.flatMap((key) => {
    const flatValue = flatValues.get(key) ?? null;
    const normalizedValue = normalizedValues.get(key) ?? null;
    // A key missing from a side that was cut may lie past the cut, so it proves nothing.
    if (flatValue === normalizedValue || (normalizedValue === null && cut.normalized) || (flatValue === null && cut.flat)) return [];
    const found = reasons.filter((reason) => reason.applies(key)).map((reason) => reason.text);
    const reason = found.length > 0 ? found.join(" ") : "No planted anomaly explains this difference.";
    return [{ key, flat: flatValue, normalized: normalizedValue, reason }];
  });
}

/** Why each key's answer differs: rows a spreadsheet sum skips, and values the migrations replaced. */
function reasonsFor(question: Comparable, skipped: SkippedRow[], conflicts: Conflict[]): Reason[] {
  const reasons: Reason[] = [];
  const exact = (key: string, text: string) => reasons.push({ applies: (candidate) => candidate === key, text });

  const skippedPerKey = new Map<string, number>();
  for (const row of skipped) for (const key of SIDES[question].skippedKeys(row)) skippedPerKey.set(key, (skippedPerKey.get(key) ?? 0) + 1);
  for (const [key, rows] of skippedPerKey) {
    exact(key, `${plural(rows, "spreadsheet row holds", "spreadsheet rows hold")} several products in one cell, so a spreadsheet sum skips ${rows === 1 ? "it" : "them"}; the normalized design counts every line.`);
  }

  for (const c of conflicts) {
    const { replaced_value: old, kept_value: kept } = c;
    if (c.entity === "product" && c.field === "name") {
      exact(old, `${quoted(old)} is an old spelling of product ${quoted(c.code)}. The normalized design stores one name, ${quoted(kept)}, from the latest order, and counts these sales there.`);
      exact(kept, `Part of this product's sales are under an old spelling in the spreadsheet, ${quoted(old)}.`);
    } else if (c.entity === "product" && c.field === "category_code" && c.replaced_category !== null && c.kept_category !== null) {
      exact(c.replaced_category, `Includes sales of product ${quoted(c.code)} (${quoted(c.name)}) from when the spreadsheet filed it under ${quoted(c.replaced_category)}; the normalized design counts all its sales under ${quoted(c.kept_category)}.`);
      exact(c.kept_category, `Misses sales of product ${quoted(c.code)} (${quoted(c.name)}) that the spreadsheet filed under ${quoted(c.replaced_category)}.`);
    } else if (c.entity === "category" && c.field === "name") {
      exact(old, `${quoted(old)} is an old spelling of category ${quoted(c.code)}, which the normalized design calls ${quoted(kept)}.`);
      exact(kept, `Part of this category's sales are under an old spelling in the spreadsheet, ${quoted(old)}.`);
    } else if (c.entity === "customer" && c.field === "city" && question === "best_customers") {
      exact(`${c.name} (${old})`, `The spreadsheet still has this customer's old city, ${quoted(old)}. The normalized design keeps one city, ${quoted(kept)}, from the latest order, and counts all their orders there.`);
      exact(`${c.name} (${kept})`, `Part of this customer's orders are under the old city ${quoted(old)} in the spreadsheet.`);
    } else if (c.entity === "customer" && c.field === "city") {
      exact(old, `Includes orders of ${quoted(c.name)} written with the old city ${quoted(old)}; the normalized design counts this customer under ${quoted(kept)}.`);
      exact(kept, `Misses orders of ${quoted(c.name)} that the spreadsheet wrote with the old city ${quoted(old)}.`);
    } else if (c.entity === "customer" && c.field === "name") {
      // The key also holds the city, so the old name matches whatever city it was written with.
      reasons.push({
        applies: (key) => key.startsWith(`${old} (`),
        text: `${quoted(old)} is an old spelling of the customer the normalized design calls ${quoted(kept)}, from the latest order.`,
      });
      reasons.push({ applies: (key) => key.startsWith(`${kept} (`), text: `Part of this customer's orders are under an old spelling in the spreadsheet, ${quoted(old)}.` });
    }
  }
  return reasons;
}

/**
 * The planted problems behind a question's differences, in plain words. `skippedTotal` counts every
 * skipped row, while `skipped` holds at most LIST_LIMIT of them.
 */
function anomaliesFor(skipped: SkippedRow[], skippedTotal: number, conflicts: Conflict[]): Comparison["anomalies"] {
  const anomalies: Comparison["anomalies"] = conflicts.map((c) => {
    const lines = plural(c.rows_affected, "order line", "order lines");
    if (c.entity === "customer" && c.field === "city") {
      return {
        kind: "update",
        entity: `customer ${quoted(c.name)}`,
        detail: `${quoted(c.replaced_value)} on ${lines}, then ${quoted(c.kept_value)}; the normalized design kept ${quoted(c.kept_value)}, from the latest order.`,
      };
    }
    if (c.entity === "product" && c.field === "category_code") {
      return {
        kind: "update",
        entity: `product ${quoted(c.code)} (${quoted(c.name)})`,
        detail: `Filed under ${quoted(c.replaced_category)} on ${lines}, then under ${quoted(c.kept_category)}; the normalized design kept ${quoted(c.kept_category)}, from the latest order.`,
      };
    }
    const entity = c.entity === "customer" ? `customer ${quoted(c.name)}` : `${c.entity} ${quoted(c.code)} (${quoted(c.name)})`;
    return {
      kind: "update",
      entity,
      detail: `Written ${quoted(c.replaced_value)} on ${lines}, then ${quoted(c.kept_value)}; the normalized design kept ${quoted(c.kept_value)}, from the latest order.`,
    };
  });
  if (skipped.length > 0) {
    // At most MAX_ROWS row numbers, so a large import can't flood the answer.
    const shown = skipped.slice(0, MAX_ROWS).map((row) => row.row_no).join(", ");
    const more = skippedTotal > MAX_ROWS ? ` and ${skippedTotal - MAX_ROWS} more` : "";
    anomalies.push({
      kind: "first_normal_form",
      entity: `spreadsheet ${skippedTotal === 1 ? "row" : "rows"} ${shown}${more}`,
      detail: `${plural(skippedTotal, "row holds", "rows hold")} several products in one cell, such as ${quoted(skipped[0].products)}, so a spreadsheet sum can't read their quantities and prices.`,
    });
  }
  return anomalies;
}

/**
 * unsold_products: the flat design has no answer at all. A product with no line in the whole
 * spreadsheet can't be in it (an insert anomaly); one that sold outside the period is there, but
 * only as sales. And a product sold on a single line vanishes if that line is deleted (a delete
 * anomaly).
 */
function unsoldStory(normalized: Row[], lines: ProductLines[]): { reasons: Reason[]; anomalies: Comparison["anomalies"] } {
  const sold = new Map(lines.map((line) => [line.product_code, line]));
  const reasons: Reason[] = [];
  const anomalies: Comparison["anomalies"] = [];
  for (const row of normalized) {
    const key = SIDES.unsold_products.key(row);
    const entity = `product ${quoted(row.product_code)} (${quoted(row.product)})`;
    if (sold.has(String(row.product_code))) {
      reasons.push({
        applies: (candidate) => candidate === key,
        text: "Sold only outside this period. The spreadsheet holds sales, not a catalog, so it can't list what didn't sell.",
      });
    } else {
      reasons.push({ applies: (candidate) => candidate === key, text: "Never sold, so the spreadsheet has no row for it (an insert anomaly)." });
      anomalies.push({ kind: "insert", entity, detail: "Never sold, so the spreadsheet has no row for it; only the normalized products table can list it." });
    }
  }
  for (const line of lines.filter((candidate) => candidate.lines === 1)) {
    anomalies.push({
      kind: "delete",
      entity: `product ${quoted(line.product_code)} (${quoted(line.product)})`,
      detail: `Sold on a single order line, spreadsheet row ${line.first_row}: delete that row and the spreadsheet forgets the product, its name, category and price. The normalized design keeps it in products.`,
    });
  }
  return { reasons, anomalies };
}
