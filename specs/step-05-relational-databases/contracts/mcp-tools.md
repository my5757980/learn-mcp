# Contract: MCP Tools of Step 05

The server at `/mcp` keeps step 04's sign-in exactly:
- the unauthorized answer, with the sign-in pointer
- the consent page, and the company chosen when connecting
- membership and role re-checked on every request
- `list_company_members`, for admins only

These are removed: the notes tools, the `note://` resources and the `summarize_notes` prompt. The
server declares only the tools capability, with `listChanged: false`.

Every tool below acts only for the caller's company, which comes from the verified token. None of
them takes query text, a company or a user. Each returns a short text summary and
`structuredContent` that matches its output schema.

## The annotations of all three tools

```json
{ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }
```

## `describe_schema`

**Description (shown to the model)**: Describes this company's sales database:
- every table: the five business tables (customers, categories, products, orders, order_items),
  and in the staging schema the original spreadsheet, its first-normal-form copy and the log of
  conflicting values the migrations resolved
- each table's columns, primary key, foreign keys and rules
- how many rows the company has in each table
- the dates of its first and last order

Use it when someone asks how the sales data is organized, or what a table or column means. Use it
also to learn which months have data before answering about "last month".

**Input**: `{}`.

**Output**:

```ts
{
  company_first_order: string | null;   // "YYYY-MM-DD", null when the company has no orders
  company_last_order: string | null;
  tables: Array<{
    table: string;                      // "public.orders", "staging.flat_sales", ...
    purpose: string;                    // from the table's COMMENT
    rows_in_your_company: number;
    columns: Array<{ name: string; type: string; required: boolean }>;
    primary_key: string[];
    foreign_keys: Array<{ columns: string[]; references: string; referenced_columns: string[] }>;
    unique: string[][];
    checks: string[];                   // as Postgres prints them, e.g. "CHECK ((quantity > 0))"
  }>;
}
```

The tables come from the database's catalog, never from a list kept in the code. Only the
row-count queries name the tables, as constants (research R11).

## `answer_business_question`

**Description (shown to the model)**: Answers one of ten fixed business questions about this
company's sales, from the normalized tables:
- `monthly_revenue`
- `top_products`
- `best_customers`
- `revenue_by_category`
- `revenue_by_city`
- `average_order_value`
- `repeat_customers`
- `largest_orders`
- `unsold_products`
- `price_paid_vs_catalog`

Pick the closest question. You can narrow it with `from_month` and `to_month` (`YYYY-MM`, both
included) and, for rankings, `limit` (1 to 20). The answer states the period it covers. It never
runs a query you write, so if no question fits, say so.

**Input**:

| Field | Type | Rule |
| --- | --- | --- |
| `question` | enum | one of the ten names |
| `from_month` | string, optional | `^\d{4}-(0[1-9]\|1[0-2])$` |
| `to_month` | string, optional | the same pattern, not before `from_month` |
| `limit` | integer, optional | 1 to 20, default 5. Only the ranked questions use it |

**Output**:

```ts
{
  question: string;
  title: string;                                // e.g. "Best customers"
  period: { from_month: string | null; to_month: string | null };  // what was actually covered
  currency: "PKR";
  columns: string[];                            // the row fields, in order
  rows: Array<Record<string, string | number>>;  // money as strings with two decimals
  summary?: Record<string, string | number>;    // totals, for the questions that have them
  message?: string;                             // e.g. no sales yet, or none in this period
}
```

**The rows of each question**:

| Question | Row fields | Ordered by | Limit |
| --- | --- | --- | --- |
| `monthly_revenue` | `month`, `revenue`, `orders`, `units` | month | at most 24 rows; `summary` holds the totals |
| `top_products` | `rank`, `product_code`, `product`, `category`, `revenue`, `units` | revenue, highest first | `limit` |
| `best_customers` | `rank`, `customer`, `city`, `spent`, `orders` | spent, highest first | `limit` |
| `revenue_by_category` | `category`, `revenue`, `share_percent` | revenue | 20 |
| `revenue_by_city` | `city`, `revenue`, `customers` | revenue | 20 |
| `average_order_value` | `month`, `average_order`, `orders` | month | 24; `summary` holds the overall average |
| `repeat_customers` | `rank`, `customer`, `city`, `orders`, `spent` | orders, then spent | `limit` |
| `largest_orders` | `rank`, `order_id`, `date`, `customer`, `total` | total, highest first | `limit` |
| `unsold_products` | `product_code`, `product`, `category`, `list_price` | product code | 20 |
| `price_paid_vs_catalog` | `product_code`, `product`, `lowest_paid`, `highest_paid`, `catalog_price` | product code | 20 |

- Revenue is the sum of `quantity × unit_price`, worked out in Postgres `numeric`.
- Ties sort by name, so the order never changes from one call to the next.
- No row contains a customer's email address (FR-023).

## `compare_designs`

**Description (shown to the model)**: Runs one question on the original flat spreadsheet
(`staging.flat_sales`) and on the normalized tables. It shows where the two answers differ, and
which anomaly causes each difference:
- a customer with two cities
- a product spelled two ways, or under two categories
- cells that hold several products

It supports `monthly_revenue`, `top_products`, `best_customers`, `revenue_by_category`,
`revenue_by_city` and `unsold_products`. Use it when someone asks why the old spreadsheet gave
different numbers, or why normalization matters.

**Input**: `question`, one of the six names, plus the same optional `from_month` and `to_month`.

**Output**:

```ts
{
  question: string;
  period: { from_month: string | null; to_month: string | null };
  currency: "PKR";
  flat: { columns: string[]; rows: Array<Record<string, string | number>>; rows_skipped: number };
  normalized: { columns: string[]; rows: Array<Record<string, string | number>> };
  differences: Array<{ key: string; flat: string | null; normalized: string | null; reason: string }>;
  anomalies: Array<{
    kind: "update" | "insert" | "delete" | "first_normal_form";
    entity: string;                     // e.g. 'customer "Al-Noor Store"'
    detail: string;                     // e.g. '"Karachi" on 9 order lines, then "Lahore"; ...'
  }>;
  explanation: string;                  // two or three plain sentences
  message?: string;                     // which lists show only their first 20 rows
}
```

- `rows_skipped` counts the flat rows whose quantity or price cell holds several values. A
  spreadsheet sum can't read those rows.
- Each side reads up to 500 rows, so every row is compared. Each list then shows its first 20
  rows, and `message` names the lists that were cut and says how to see the rest.
- Stored values (names, cities, codes) inside `reason`, `entity` and `detail` are JSON-quoted, so
  they can't read as the server's own words.
- For `unsold_products`, `flat.rows` is empty, and `explanation` says the flat design can't
  record a product without a sale.

## Errors

| Case | Result |
| --- | --- |
| An unknown `question`, a malformed month, or `limit` outside 1 to 20 | refused by the input schema, with the field named; no query runs |
| `from_month` after `to_month` | `isError: true`: "from_month must not be after to_month" |
| A month with no sales, or a company with no sales | not an error: empty `rows` and a `message`, with the company's first and last order dates when it has any |
| The database can't be reached, times out, or drops the connection | `isError: true`: "The sales database isn't reachable right now. Try again in a moment. (ref <uuid>)" |
| No token, or a bad one | step 04's 401 answer, with the sign-in pointer |
| A person removed from the company | refused on the next call, as in step 04 |

No error message contains a connection string, a host's password or a stack trace.

## Text summaries

Each tool's text sums up its result in a few lines. For example: "Best customers, Dec 2025 to Nov
2026 (PKR): 1. Al-Noor Store, Karachi: 482,350.00 in 14 orders; 2. …". The full rows are in
`structuredContent`.
