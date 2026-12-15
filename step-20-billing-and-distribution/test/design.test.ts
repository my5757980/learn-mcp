import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATEGORIES, CUSTOMERS, DEMO_COMPANY, PLANTED, PRODUCTS, SIZE } from "../scripts/sample-data-plan.ts";
import { inRolledBackTransaction, ownerClient, uniqueOrgId } from "./helpers/pg";

// The design (FR-007 to FR-012, SC-002 to SC-004), checked on the demo company the migrations
// load. Every change here happens inside a transaction that rolls back, because all the test
// files share this database.

let client: pg.Client;
beforeAll(async () => {
  client = await ownerClient();
});
afterAll(async () => {
  await client.end();
});

async function one<R>(text: string, values: unknown[] = [DEMO_COMPANY]): Promise<R> {
  const { rows } = await client.query(text, values);
  return rows[0] as R;
}

async function count(table: string): Promise<number> {
  // The table names are constants in this file, never input.
  return (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`)).n;
}

describe("the totals (SC-002)", () => {
  it("are the same in the spreadsheet, in first normal form and in the final tables", async () => {
    const totals = "count(*)::int AS lines, sum(quantity)::int AS units, sum(quantity * unit_price)::numeric(14,2)::text AS revenue";
    // The spreadsheet's cells split here independently of migration 0002, to check its work.
    const flat = await one(
      `SELECT ${totals} FROM (
         SELECT trim(cell.q)::int AS quantity, trim(cell.p)::numeric AS unit_price
         FROM staging.flat_sales AS f
         CROSS JOIN LATERAL unnest(string_to_array(f.quantity, ';'), string_to_array(f.unit_price, ';')) AS cell(q, p)
         WHERE f.org_id = $1
       ) AS split`,
    );
    const firstNormalForm = await one(`SELECT ${totals} FROM staging.sales_1nf WHERE org_id = $1`);
    const final = await one(`SELECT ${totals} FROM public.order_items WHERE org_id = $1`);
    expect(final).toMatchObject({ lines: SIZE.lines });
    expect(firstNormalForm).toEqual(final);
    expect(flat).toEqual(final);
    expect(await count("public.orders")).toBe(SIZE.orders);
  });
});

describe("one row per thing (US1 scenario 6)", () => {
  it.each([
    ["customer email", "public.customers", "email"],
    ["product code", "public.products", "product_code"],
    ["category code", "public.categories", "category_code"],
  ])("lists each %s exactly once", async (_thing, table, column) => {
    const { rows } = await client.query(
      `SELECT ${column} AS key, count(*)::int AS n FROM ${table} WHERE org_id = $1 GROUP BY ${column} HAVING count(*) <> 1`,
      [DEMO_COMPANY],
    );
    expect(rows).toEqual([]);
  });

  it("holds every customer, product and category once, however the spreadsheet wrote them", async () => {
    expect(await count("public.customers")).toBe(CUSTOMERS.length);
    expect(await count("public.products")).toBe(PRODUCTS.length + PLANTED.neverSold.length);
    expect(await count("public.categories")).toBe(CATEGORIES.length);
    const sana = await one<{ emails: string[] }>(
      "SELECT array_agg(DISTINCT customer_email ORDER BY customer_email) AS emails FROM staging.flat_sales WHERE org_id = $1 AND lower(customer_email) = $2",
      [DEMO_COMPANY, PLANTED.mixedCaseEmail.email],
    );
    expect(sana.emails).toEqual([PLANTED.mixedCaseEmail.written, PLANTED.mixedCaseEmail.email]);
  });

  it("keeps products that were never sold (FR-012)", async () => {
    const { rows } = await client.query<{ code: string }>(
      `SELECT p.product_code AS code FROM public.products AS p
       WHERE p.org_id = $1
         AND NOT EXISTS (SELECT 1 FROM public.order_items AS i WHERE i.org_id = p.org_id AND i.product_code = p.product_code)
       ORDER BY 1`,
      [DEMO_COMPANY],
    );
    expect(rows.map((row) => row.code)).toEqual(PLANTED.neverSold.map((product) => product.code));
  });
});

describe("the conflicts (FR-011)", () => {
  const planted = [
    {
      entity: "customer",
      entity_key: PLANTED.twoCities.email,
      field: "city",
      kept_value: PLANTED.twoCities.kept,
      replaced_value: PLANTED.twoCities.old,
      linesWithOld: "SELECT count(*)::int AS n FROM staging.sales_1nf WHERE org_id = $1 AND customer_email = $2 AND customer_city = $3",
    },
    {
      entity: "product",
      entity_key: PLANTED.twoSpellings.code,
      field: "name",
      kept_value: PLANTED.twoSpellings.kept,
      replaced_value: PLANTED.twoSpellings.old,
      linesWithOld: "SELECT count(*)::int AS n FROM staging.sales_1nf WHERE org_id = $1 AND product_code = $2 AND product_name = $3",
    },
    {
      entity: "product",
      entity_key: PLANTED.twoCategories.code,
      field: "category_code",
      kept_value: PLANTED.twoCategories.kept,
      replaced_value: PLANTED.twoCategories.old,
      linesWithOld: "SELECT count(*)::int AS n FROM staging.sales_1nf WHERE org_id = $1 AND product_code = $2 AND category_code = $3",
    },
  ];

  it("logs exactly the planted conflicts, with how many order lines had the replaced value", async () => {
    const expected = [];
    for (const { linesWithOld, ...conflict } of planted) {
      const lines = await one<{ n: number }>(linesWithOld, [DEMO_COMPANY, conflict.entity_key, conflict.replaced_value]);
      expect(lines.n).toBeGreaterThan(0);
      expected.push({ ...conflict, rows_affected: lines.n });
    }
    const { rows } = await client.query(
      `SELECT entity, entity_key, field, kept_value, replaced_value, rows_affected
       FROM staging.resolved_conflicts WHERE org_id = $1 ORDER BY entity, entity_key, field`,
      [DEMO_COMPANY],
    );
    expect(rows).toEqual(expected);
  });

  it.each([
    [
      "each customer's name and city",
      `SELECT c.email FROM public.customers AS c
       CROSS JOIN LATERAL (SELECT s.customer_name, s.customer_city FROM staging.sales_1nf AS s
         WHERE s.org_id = c.org_id AND s.customer_email = c.email
         ORDER BY s.order_date DESC, s.order_number DESC LIMIT 1) AS latest
       WHERE c.org_id = $1 AND (latest.customer_name <> c.name OR latest.customer_city <> c.city)`,
    ],
    [
      "each product's name and category",
      `SELECT p.product_code FROM public.products AS p
       CROSS JOIN LATERAL (SELECT s.product_name, s.category_code FROM staging.sales_1nf AS s
         WHERE s.org_id = p.org_id AND s.product_code = p.product_code
         ORDER BY s.order_date DESC, s.order_number DESC LIMIT 1) AS latest
       WHERE p.org_id = $1 AND (latest.product_name <> p.name OR latest.category_code <> p.category_code)`,
    ],
    [
      "each category's name",
      `SELECT c.category_code FROM public.categories AS c
       CROSS JOIN LATERAL (SELECT s.category_name FROM staging.sales_1nf AS s
         WHERE s.org_id = c.org_id AND s.category_code = c.category_code
         ORDER BY s.order_date DESC, s.order_number DESC LIMIT 1) AS latest
       WHERE c.org_id = $1 AND latest.category_name <> c.name`,
    ],
  ])("takes %s from the most recent order", async (_what, mismatches) => {
    expect((await client.query(mismatches, [DEMO_COMPANY])).rows).toEqual([]);
  });
});

describe("the price kept on purpose (SC-004)", () => {
  it("leaves every past order's total unchanged when a list price changes", async () => {
    const totals = async () =>
      (
        await client.query(
          "SELECT order_id, sum(quantity * unit_price)::text AS total FROM public.order_items WHERE org_id = $1 GROUP BY order_id ORDER BY order_id",
          [DEMO_COMPANY],
        )
      ).rows;
    await inRolledBackTransaction(client, async () => {
      const before = await totals();
      expect(before).toHaveLength(SIZE.orders);
      await client.query("UPDATE public.products SET list_price = list_price + 100 WHERE org_id = $1", [DEMO_COMPANY]);
      expect(await totals()).toEqual(before);
    });
  });

  it("keeps the old price on orders placed before a real price change", async () => {
    const { code, old, kept } = PLANTED.priceChange;
    const { rows } = await client.query<{ price: string }>(
      "SELECT DISTINCT unit_price::text AS price FROM public.order_items WHERE org_id = $1 AND product_code = $2 ORDER BY 1",
      [DEMO_COMPANY, code],
    );
    expect(rows.map((row) => row.price)).toEqual([old, kept]);
    const product = await one<{ price: string }>(
      "SELECT list_price::text AS price FROM public.products WHERE org_id = $1 AND product_code = $2",
      [DEMO_COMPANY, code],
    );
    expect(product.price).toBe(kept);
  });
});

describe("the database's rules (SC-003)", () => {
  const line = "INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price) VALUES ($1, $2, ";
  const customer = "INSERT INTO public.customers (org_id, customer_id, name, email, city) VALUES ($1, 9001, ";
  const firstOrder = SIZE.firstOrderNumber;
  // P-26 was never sold, so a new line for it can't clash with an existing one.
  it.each([
    ["a missing required value", "INSERT INTO public.customers (org_id, customer_id, name, email) VALUES ($1, 9001, 'No City', 'no.city@example.com')", [], "23502"],
    ["a quantity of zero", `${line}'P-26', 0, 100)`, [firstOrder], "23514"],
    ["a negative quantity", `${line}'P-26', -2, 100)`, [firstOrder], "23514"],
    ["a negative price paid", `${line}'P-26', 1, -5)`, [firstOrder], "23514"],
    ["a negative list price", "UPDATE public.products SET list_price = -1 WHERE org_id = $1 AND product_code = 'P-01'", [], "23514"],
    ["a second customer with the same email", `${customer}'Someone Else', $2, 'Karachi')`, [PLANTED.twoCities.email], "23505"],
    ["an order line for a product that doesn't exist", `${line}'P-99', 1, 100)`, [firstOrder], "23503"],
    ["an order line for an order that doesn't exist", `${line}'P-26', 1, 100)`, [999_999], "23503"],
    ["an email with capitals", `${customer}'Capital Letters', 'Capital@Example.com', 'Karachi')`, [], "23514"],
    ["an email without an @", `${customer}'No At Sign', 'no-at-sign.example.com', 'Karachi')`, [], "23514"],
    ["a blank name", "INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'C-NEW', '   ')", [], "23514"],
  ])("refuses %s", async (_case, statement, values, code) => {
    await inRolledBackTransaction(client, async () => {
      await expect(client.query(statement, [DEMO_COMPANY, ...values])).rejects.toMatchObject({ code });
    });
  });

  it("refuses an order line that points at another company's product", async () => {
    const other = uniqueOrgId("other");
    await inRolledBackTransaction(client, async () => {
      await client.query("INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'C-GRO', 'Groceries')", [other]);
      await client.query(
        "INSERT INTO public.products (org_id, product_code, name, category_code, list_price) VALUES ($1, 'P-90', 'Only Theirs', 'C-GRO', 10)",
        [other],
      );
      await expect(client.query(`${line}'P-90', 1, 10)`, [DEMO_COMPANY, firstOrder])).rejects.toMatchObject({ code: "23503" });
    });
  });

  it("accepts the same email in two companies", async () => {
    const other = uniqueOrgId("other");
    await inRolledBackTransaction(client, async () => {
      await client.query("INSERT INTO public.customers (org_id, customer_id, name, email, city) VALUES ($1, 1, 'Hamza Siddiqui', $2, 'Karachi')", [
        other,
        PLANTED.twoCities.email,
      ]);
      const both = await one<{ n: number }>(
        "SELECT count(*)::int AS n FROM public.customers WHERE org_id IN ($1, $2) AND email = $3",
        [DEMO_COMPANY, other, PLANTED.twoCities.email],
      );
      expect(both.n).toBe(2);
    });
  });
});
