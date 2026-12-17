// Two tiny companies with answers worked out by hand (SC-005), for answer_business_question.
//
// test/global-setup.ts loads them once per run, as fixture-a and fixture-b, after the migrations.
// They are small on purpose, so every number below can be checked with a pencil. Company B reuses
// one of A's emails and one of A's product codes, to prove that each company sees only its own.
// This file has no imports, so it runs in Node (the global setup) and in workerd (the tests).

export type Variant = "A" | "B";

/** The part of a pg client the loader uses. */
export interface FixtureClient {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

interface Fixture {
  categories: [code: string, name: string][];
  products: [code: string, name: string, category: string, listPrice: string][];
  customers: [id: number, name: string, email: string, city: string][];
  orders: [id: number, date: string, customerId: number, lines: [product: string, quantity: number, unitPrice: string][]][];
}

const FIXTURES: Record<Variant, Fixture> = {
  A: {
    categories: [
      ["C-1", "Tea"],
      ["C-2", "Rice"],
      ["C-3", "Soap"],
    ],
    products: [
      ["P-1", "Green Tea", "C-1", "500.00"],
      ["P-2", "Basmati Rice", "C-2", "2000.00"],
      ["P-3", "Black Tea", "C-1", "800.00"],
      ["P-4", "Bath Soap", "C-3", "150.00"], // never sold
    ],
    customers: [
      [1, "Ali Traders", "ali@example.com", "Karachi"], // several orders
      [2, "Bano Store", "bano@example.com", "Lahore"],
      [3, "Chand Mart", "chand@example.com", "Karachi"],
    ],
    orders: [
      // order, date, customer, lines (product, quantity, price paid)      total
      [101, "2026-01-10", 1, [["P-1", 2, "500.00"], ["P-2", 1, "2000.00"]]], // 1000 + 2000 = 3000.00
      [102, "2026-01-25", 2, [["P-3", 1, "800.00"], ["P-1", 4, "500.00"]]], //  800 + 2000 = 2800.00
      [103, "2026-02-05", 1, [["P-2", 2, "1800.00"]]], //         3600.00, below the 2000.00 list price
      [104, "2026-03-15", 3, [["P-1", 4, "500.00"], ["P-3", 1, "800.00"]]], // 2000 +  800 = 2800.00
      [105, "2026-03-20", 1, [["P-3", 2, "800.00"]]], //                          1600.00
    ],
  },
  B: {
    categories: [["S-1", "Spices"]],
    products: [
      ["P-2", "Red Chilli Powder", "S-1", "300.00"], // the same code as A's Basmati Rice
      ["P-9", "Turmeric", "S-1", "250.00"],
    ],
    customers: [
      [1, "Ali Wholesale", "ali@example.com", "Quetta"], // the same email as A's Ali Traders
      [2, "Zara Foods", "zara@example.com", "Multan"],
      // A customer number A doesn't have, with no orders, so B's totals don't change. The data
      // matrix asks for it as A (test/data-matrix.test.ts, research R14).
      [9, "Noor Distributors", "noor@example.com", "Peshawar"],
    ],
    orders: [
      [201, "2026-02-10", 1, [["P-2", 10, "300.00"]]], //                      3000.00
      [202, "2026-04-02", 2, [["P-9", 4, "250.00"], ["P-2", 1, "300.00"]]], // 1000 + 300 = 1300.00
    ],
  },
};

/** Inserts one fixture company's customers, categories, products, orders and lines. */
export async function loadFixtureCompany(client: FixtureClient, orgId: string, variant: Variant): Promise<void> {
  const data = FIXTURES[variant];
  for (const [code, name] of data.categories) {
    await client.query("INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, $2, $3)", [orgId, code, name]);
  }
  for (const [code, name, category, price] of data.products) {
    await client.query(
      "INSERT INTO public.products (org_id, product_code, name, category_code, list_price) VALUES ($1, $2, $3, $4, $5)",
      [orgId, code, name, category, price],
    );
  }
  for (const [id, name, email, city] of data.customers) {
    await client.query("INSERT INTO public.customers (org_id, customer_id, name, email, city) VALUES ($1, $2, $3, $4, $5)", [
      orgId,
      id,
      name,
      email,
      city,
    ]);
  }
  for (const [id, date, customerId, lines] of data.orders) {
    // created_at is NULL, as for the spreadsheet's orders: nobody recorded these with create_order.
    await client.query("INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at) VALUES ($1, $2, $3, $4, NULL)", [
      orgId,
      id,
      date,
      customerId,
    ]);
    for (const [product, quantity, price] of lines) {
      await client.query(
        "INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price) VALUES ($1, $2, $3, $4, $5)",
        [orgId, id, product, quantity, price],
      );
    }
  }
}

type Row = Record<string, string | number>;
export interface ExpectedAnswer {
  rows: Row[];
  summary?: Row;
}

/** A's whole history: its first order is in January 2026 and its last in March 2026. */
export const PERIOD_A = { from_month: "2026-01", to_month: "2026-03" };
export const DATES_A = { first: "2026-01-10", last: "2026-03-20" };

/** Company A's answer to each question over its whole history, with the default limit of 5. */
export const EXPECTED_A = {
  // January: orders 101 and 102, 3000 + 2800 = 5800.00, units 2+1 + 1+4 = 8.
  // February: order 103, 3600.00, units 2. March: orders 104 and 105, 2800 + 1600 = 4400.00, units 4+1 + 2 = 7.
  monthly_revenue: {
    rows: [
      { month: "2026-01", revenue: "5800.00", orders: 2, units: 8 },
      { month: "2026-02", revenue: "3600.00", orders: 1, units: 2 },
      { month: "2026-03", revenue: "4400.00", orders: 2, units: 7 },
    ],
    summary: { revenue: "13800.00", orders: 5, units: 17 },
  },
  // P-2: 2000 + 3600 = 5600.00 (1 + 2 units). P-1: 1000 + 2000 + 2000 = 5000.00 (2 + 4 + 4).
  // P-3: 800 + 800 + 1600 = 3200.00 (1 + 1 + 2). P-4 was never sold.
  top_products: {
    rows: [
      { rank: 1, product_code: "P-2", product: "Basmati Rice", category: "Rice", revenue: "5600.00", units: 3 },
      { rank: 2, product_code: "P-1", product: "Green Tea", category: "Tea", revenue: "5000.00", units: 10 },
      { rank: 3, product_code: "P-3", product: "Black Tea", category: "Tea", revenue: "3200.00", units: 4 },
    ],
  },
  // Ali: 3000 + 3600 + 1600 = 8200.00 in 3 orders. Bano and Chand tie at 2800.00, so by name.
  best_customers: {
    rows: [
      { rank: 1, customer: "Ali Traders", city: "Karachi", spent: "8200.00", orders: 3 },
      { rank: 2, customer: "Bano Store", city: "Lahore", spent: "2800.00", orders: 1 },
      { rank: 3, customer: "Chand Mart", city: "Karachi", spent: "2800.00", orders: 1 },
    ],
  },
  // Tea: 5000 + 3200 = 8200.00, 8200 / 13800 = 59.42 %. Rice: 5600.00, 40.58 %. Soap sold nothing.
  revenue_by_category: {
    rows: [
      { category: "Tea", revenue: "8200.00", share_percent: 59.4 },
      { category: "Rice", revenue: "5600.00", share_percent: 40.6 },
    ],
  },
  // Karachi: Ali 8200 + Chand 2800 = 11000.00, two customers. Lahore: Bano 2800.00.
  revenue_by_city: {
    rows: [
      { city: "Karachi", revenue: "11000.00", customers: 2 },
      { city: "Lahore", revenue: "2800.00", customers: 1 },
    ],
  },
  // January 5800 / 2, February 3600 / 1, March 4400 / 2. Overall 13800 / 5 = 2760.00.
  average_order_value: {
    rows: [
      { month: "2026-01", average_order: "2900.00", orders: 2 },
      { month: "2026-02", average_order: "3600.00", orders: 1 },
      { month: "2026-03", average_order: "2200.00", orders: 2 },
    ],
    summary: { average_order: "2760.00", orders: 5 },
  },
  // Only Ali ordered more than once.
  repeat_customers: {
    rows: [{ rank: 1, customer: "Ali Traders", city: "Karachi", orders: 3, spent: "8200.00" }],
  },
  // 102 and 104 tie at 2800.00, so by customer name: Bano before Chand.
  largest_orders: {
    rows: [
      { rank: 1, order_id: 103, date: "2026-02-05", customer: "Ali Traders", total: "3600.00" },
      { rank: 2, order_id: 101, date: "2026-01-10", customer: "Ali Traders", total: "3000.00" },
      { rank: 3, order_id: 102, date: "2026-01-25", customer: "Bano Store", total: "2800.00" },
      { rank: 4, order_id: 104, date: "2026-03-15", customer: "Chand Mart", total: "2800.00" },
      { rank: 5, order_id: 105, date: "2026-03-20", customer: "Ali Traders", total: "1600.00" },
    ],
  },
  unsold_products: {
    rows: [{ product_code: "P-4", product: "Bath Soap", category: "Soap", list_price: "150.00" }],
  },
  // Basmati Rice sold at 2000.00 in January and 1800.00 in February; the catalog says 2000.00.
  price_paid_vs_catalog: {
    rows: [
      { product_code: "P-1", product: "Green Tea", lowest_paid: "500.00", highest_paid: "500.00", catalog_price: "500.00" },
      { product_code: "P-2", product: "Basmati Rice", lowest_paid: "1800.00", highest_paid: "2000.00", catalog_price: "2000.00" },
      { product_code: "P-3", product: "Black Tea", lowest_paid: "800.00", highest_paid: "800.00", catalog_price: "800.00" },
    ],
  },
} satisfies Record<string, ExpectedAnswer>;

/** B's whole history: February to April 2026. */
export const PERIOD_B = { from_month: "2026-02", to_month: "2026-04" };

/** Company B's answers to two questions. */
export const EXPECTED_B = {
  // P-2: 3000 + 300 = 3300.00 (10 + 1 units). P-9: 1000.00 (4 units).
  top_products: {
    rows: [
      { rank: 1, product_code: "P-2", product: "Red Chilli Powder", category: "Spices", revenue: "3300.00", units: 11 },
      { rank: 2, product_code: "P-9", product: "Turmeric", category: "Spices", revenue: "1000.00", units: 4 },
    ],
  },
  best_customers: {
    rows: [
      { rank: 1, customer: "Ali Wholesale", city: "Quetta", spent: "3000.00", orders: 1 },
      { rank: 2, customer: "Zara Foods", city: "Multan", spent: "1300.00", orders: 1 },
    ],
  },
} satisfies Record<string, ExpectedAnswer>;

/** Names and numbers that belong to only one of the two companies, for the isolation test. */
export const ONLY_A = ["Ali Traders", "Bano Store", "Chand Mart", "Green Tea", "Basmati Rice", "Black Tea", "Bath Soap", "Karachi", "Lahore", "13800.00", "8200.00"];
export const ONLY_B = [
  "Ali Wholesale",
  "Zara Foods",
  "Noor Distributors",
  "Red Chilli Powder",
  "Turmeric",
  "Spices",
  "Quetta",
  "Multan",
  "Peshawar",
  "4300.00",
  "3300.00",
];
