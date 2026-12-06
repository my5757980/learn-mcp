# Contract: MCP Tools of Step 06

The server at `/mcp` keeps step 05's sign-in and its four tools as they are:
- step 04's unauthorized answer, the consent page, the company chosen when connecting, and
  membership and role re-checked on every request
- `list_company_members`, for admins only
- `describe_schema`, `answer_business_question` and `compare_designs`, with the inputs, outputs
  and errors of [step 05's contract](../../step-05-relational-databases/contracts/mcp-tools.md).
  Their database work now runs through `forTenant`, as the connector role, through Hyperdrive.

Changed while building (T077): the consent page's words. Step 05's page said the app could only
read ("It can't change anything."), which stopped being true when `create_order` arrived. The page
now says the app can read the company's sales data and record new orders, that an admin can also
list its members, and that it can't change or delete what is already there. The company page says
the app will read sales data and record orders in the company chosen. Everything else about
sign-in is unchanged.

Changed while building (T082): `compare_designs` reads up to 500 rows a side, and now counts the
spreadsheet side's rows before that limit, as it already did for the normalized side. When the
spreadsheet answer has more, its `message` says so, and it lists no difference for a key missing
from the cut side, which can't prove the key absent. Its inputs and output schema are unchanged.

Step 06 adds three tools. Like the others, each acts only for the caller's company, which comes
from the verified token. None takes SQL, a company or a person. Each returns a short text summary
and `structuredContent` that matches its output schema. Money is a string with two decimals, in
PKR, worked out in Postgres `numeric`.

## Annotations

| Tool | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| --- | --- | --- | --- | --- |
| `list_company_members` | true | false | true | false |
| `describe_schema` | true | false | true | false |
| `answer_business_question` | true | false | true | false |
| `compare_designs` | true | false | true | false |
| `list_orders` | true | false | true | false |
| `get_sales_summary` | true | false | true | false |
| `create_order` | **false** | false | **false** | false |

`create_order` adds a new order on every call, so it isn't idempotent. It changes nothing that
exists, so it isn't destructive. It works only on the company's own data, so it isn't open world
(FR-020, SC-014).

## Shared input rules

| Field | Rule |
| --- | --- |
| a date | `YYYY-MM-DD`, a real calendar date |
| a month | `^\d{4}-(0[1-9]\|1[0-2])$`, as in step 05 |
| `customer_id` | an integer from 1 to 2,147,483,647 |
| `product_code` | `^[A-Za-z0-9_-]{1,32}$`, such as `P-01` |

## `list_orders`

**Title**: List orders

**Description (shown to the model)**: Lists this company's orders, newest first (by date, then by
order number), one page at a time. Each order shows its number, date, customer, city, number of
lines and total. You can filter by a date range (`from_date` and `to_date`, both included), by a
customer number and by a product code. A product filter keeps the orders that contain that
product, and still shows each order's full total. If `has_more` is true, call again with the same
filters and `cursor` set to `next_cursor` for the next page. Never shows email addresses.

**Input**:

| Field | Type | Rule |
| --- | --- | --- |
| `from_date` | string, optional | a date |
| `to_date` | string, optional | a date, not before `from_date` |
| `customer_id` | integer, optional | a customer number |
| `product_code` | string, optional | a product code |
| `page_size` | integer, optional | 1 to 50, default 20 |
| `cursor` | string, optional | at most 200 characters: `next_cursor` from the previous page |

**Output**:

```ts
{
  currency: "PKR";
  filters: {
    from_date: string | null;
    to_date: string | null;
    customer_id: number | null;
    product_code: string | null;
  };
  page_size: number;
  orders: Array<{
    order_id: number;
    order_date: string;      // "YYYY-MM-DD"
    customer_id: number;
    customer: string;
    city: string;
    lines: number;
    total: string;           // "3000.00"
  }>;                        // at most page_size, so at most 50
  has_more: boolean;
  next_cursor: string | null; // null when has_more is false
  message?: string;          // when nothing matches, see below
}
```

**Paging**:
- Keyset paging on `(order_date, order_id)`, newest first (research R10).
- An order created between two pages is newer than every page already served, so the remaining
  pages neither repeat nor skip an order (SC-001).
- The marker is signed, and bound to the company and the filters (research R9). The page size may
  change between pages.

**When nothing matches** (spec US2 scenario 4 and edge cases):
- filters that match nothing: "No orders match these filters. This company's orders run from
  2025-12-01 to 2026-11-28."
- a company with no orders at all: "This company has no orders yet."

A filter on another company's customer or product reads exactly like a filter on one that doesn't
exist.

**Text**: for example, "Orders 1 to 20, newest first (PKR): #1200 on 2026-11-28, Al-Noor Store,
Karachi, 3 lines, 12,450.00; … More orders follow: pass next_cursor."

## `get_sales_summary`

**Title**: Sales summary

**Description (shown to the model)**: Totals this company's sales (revenue, orders and units) by
month, by product or by customer, for an optional range of months (`from_month` and `to_month`,
`YYYY-MM`, both included). Months come in calendar order from the start of the range; products and
customers come biggest first. You get at most `limit` groups (1 to 50, default 12), the overall
total for the whole range, and how many groups were left out. For the latest months of a long
range, give a later `from_month`.

**Input**:

| Field | Type | Rule |
| --- | --- | --- |
| `group_by` | enum | `month`, `product` or `customer` |
| `from_month` | string, optional | a month |
| `to_month` | string, optional | a month, not before `from_month` |
| `limit` | integer, optional | 1 to 50, default 12 |

A missing end of the range defaults to the company's first or last order month, as in step 05.

**Output**:

```ts
{
  group_by: "month" | "product" | "customer";
  period: { from_month: string | null; to_month: string | null }; // what was covered
  currency: "PKR";
  groups: Array<
    | { month: string; revenue: string; orders: number; units: number }
    | { product_code: string; product: string; category: string; revenue: string; orders: number; units: number }
    | { customer_id: number; customer: string; city: string; revenue: string; orders: number; units: number }
  >;                                   // at most limit, so at most 50
  total: { revenue: string; orders: number; units: number }; // the whole period
  groups_left_out: number;
  message?: string;                    // e.g. no sales in this period
}
```

**The queries** (research R11):
- `month` runs `answer_business_question`'s `monthly_revenue` query as it is.
- `product` and `customer` run sibling queries in the same file, with the same joins, filters and
  order as `top_products` and `best_customers`.
- `total` comes from one period-totals query, the same for all three groupings.
- So for the same period, each group's revenue equals step 05's answer exactly, and the groups of a
  complete answer add up to `total` (SC-002).

**Text**: for example, "Sales by product, Dec 2025 to Nov 2026 (PKR): total 1,482,350.00 from 200
orders. 1. P-03 Black Tea: 214,400.00, 61 orders; … 4 more products not shown."

## `create_order`

**Title**: Record an order

**Description (shown to the model)**: Records a new order for this company: a customer number, and
1 to 20 lines of product code and quantity (1 to 1,000, each product once). The date is today
(UTC) unless you give an earlier `order_date`. Prices come from the catalog: you can't set them.
Each call creates a new order with the company's next order number, so confirm the customer,
products and quantities with the person before calling, and don't call again to retry unless an
error said nothing was saved.

**Input**:

| Field | Type | Rule |
| --- | --- | --- |
| `customer_id` | integer | a customer number |
| `lines` | array of `{ product_code, quantity }` | 1 to 20 lines. `product_code` is a product code. `quantity` is an integer from 1 to 1,000. Each product code at most once |
| `order_date` | string, optional | a date, not after today in UTC. Default: today in UTC |

No price, company or person is accepted (FR-015).

**Output**:

```ts
{
  order_id: number;            // the company's next order number
  order_date: string;          // "YYYY-MM-DD"
  customer_id: number;
  customer: string;
  city: string;
  currency: "PKR";
  lines: Array<{
    product_code: string;
    product: string;
    quantity: number;
    unit_price: string;        // copied from the catalog price in the same transaction
    line_total: string;
  }>;                          // in the order they were given
  total: string;
  created_at: string;          // ISO 8601, from the database
}
```

The person who created the order is stored as `created_by`, from the verified token. It isn't in
the answer.

**What happens** (research R12): one write transaction in `forTenant`. It takes the company's
lock, checks the customer and the products, reads the next order number, inserts the order and its
lines (prices copied from the catalog), and commits. If anything fails, nothing is saved.

**Text**: for example, "Order #1201 saved for Al-Noor Store, Karachi, dated 2026-12-05 (PKR): 3 ×
P-01 Green Tea at 500.00 = 1,500.00; 1 × P-02 Basmati Rice at 2,000.00 = 2,000.00. Total
3,500.00."

## Errors

| Case | Result |
| --- | --- |
| A malformed date, month, customer number or product code; a page size, limit or quantity out of range; no lines or more than 20; an unknown `group_by`; a marker over 200 characters | refused by the input schema, with the field named; no query runs |
| A product code twice in `lines` | refused by the input schema: "lines: each product may appear only once, and P-01 appears twice. Put its whole quantity on one line." |
| `from_date` after `to_date`, or `from_month` after `to_month` | `isError: true`: "from_date must not be after to_date" (or the month version) |
| `order_date` in the future | `isError: true`: "order_date: 2026-12-09 is after today (2026-12-05, UTC). Leave it out for today, or give an earlier date." |
| A marker that was changed, made for other filters or another company, or not made by the server | `isError: true`: "That page marker isn't valid for these filters. Call list_orders again without a cursor to start from the newest order." |
| A customer number that doesn't exist, or belongs to another company | `isError: true`, the same words for both: "customer_id: no customer with number 9 was found. Use a customer number from list_orders." When the caller's own company has no customers at all, it adds "This company has no customers yet." |
| Product codes that don't exist, or belong to another company | `isError: true`, the same words for both, naming every code not found: "lines: no product with code P-9 was found. Use product codes from get_sales_summary (by product) or answer_business_question (unsold_products)." |
| No orders match, or no sales in the period | not an error: an empty list and a `message` |
| The database can't be reached, times out or drops the connection, before the order is committed | `isError: true`: "The order was not saved: the sales database isn't reachable right now. Try again in a moment. (ref <uuid>)". The read tools keep step 05's message |
| The connection drops after the commit was sent | `isError: true`: "The sales database stopped answering while the order was being saved, so it may or may not have been saved. Check list_orders for this customer before trying again. (ref <uuid>)" |
| No token, or a bad one | step 04's 401 answer, with the sign-in pointer |
| A person removed from the company | refused on the next call, as in step 04 |

No error message holds a connection string, a password, a stack trace or another company's data.
The log line for a database error starts with the company and holds no rows (FR-025).

## Identical "not found"

The rules hide another company's customers and products, so the connector sees exactly what it
would see if they didn't exist. The same queries run in both cases, and the tool builds one message
from the numbers it was given, so the two cases get the same words and fields (FR-019, research
R12).
