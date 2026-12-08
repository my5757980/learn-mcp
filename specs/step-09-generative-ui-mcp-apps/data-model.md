# Data Model: Step 09 Generative UI with MCP Apps

No table, column, rule or right changes: the screens use step 08's data through its tools. This file
describes the new tool's data, what each screen keeps while it is open, and the generated module.

## The order form's data (`open_order_form`)

Read in one `withTenant(ctx, env, "read", …)` transaction, each query with `org_id = $1` (the
company from the token), on top of the forced row-level security:

| Query | Rows | Order | Limit |
| --- | --- | --- | --- |
| Customers | `customer_id`, `name`, `city` from `public.customers` (never `email`) | name, then number | 100 |
| Products | `product_code`, `name`, the category's `name`, `list_price` as text with two decimals, from `public.products` joined to `public.categories` on `(org_id, category_code)` | name, then code | 100 |
| Counts | `count(*)` of each table | | |

`customers_left_out` and `products_left_out` are the counts minus what was returned. The currency
comes from the company's settings, and today's date is UTC, as in `create_order`.

## The order rules (`src/shared/order-rules.ts`)

| Rule | Value | Used by |
| --- | --- | --- |
| Lines per order | 1 to 20, each product once | `create_order`, the form |
| Quantity | whole number, 1 to 1,000 | both |
| Customer number | whole number, 1 to step 06's `MAX_CUSTOMER_ID` | both |
| Product code | step 06's pattern (1 to 32 letters, digits, `-` or `_`) | both |
| Order date | `YYYY-MM-DD`, a real date, not after today (UTC) | both |

## What each screen keeps while open (no storage; gone when the chat closes)

| Screen | State | Changes when |
| --- | --- | --- |
| Orders table | the tool's arguments, the orders shown (pages joined, newest first), `next_cursor`, `has_more`, currency, threshold, loading, error | a result arrives; "more" adds the next page (a page that repeats an order number is refused) |
| Sales chart | grouping, period, groups, totals, groups left out, currency, the model's `limit`, loading, error | a result arrives; another grouping is picked (same months, same limit) |
| Order form | customer, lines (product and quantity), date, field errors, `idle` / `sending` / `saved` / `refused` / `unknown`, the saved order | each edit; send (`idle` → `sending` → `saved`, `refused` or `unknown`). `saved` is final. `unknown` (no answer came back, so the order may exist) is final too |

## The generated module (`src/widgets/bundles.generated.ts`, git-ignored)

```ts
export const SCREENS = {
  "orders-table": { uri: "ui://stockroom/orders-table-<hash>.html", html: "<!doctype html>…", bytes: 0, hash: "…" },
  "sales-chart":  { … },
  "order-form":   { … },
} as const;
```

Written only by `npm run build:widgets`, after the budget check. `src/widgets/resources.ts` and the
three tools read the URIs from it, so a link and its resource can't disagree.

## Files

| Path | Kind |
| --- | --- |
| `widgets/<screen>/index.html`, `main.tsx`, `<Screen>.tsx`, one pure module | screen source |
| `widgets/shared/*` | shared screen code and styles |
| `widgets/dist/` | build output, git-ignored |
| `src/widgets/bundles.generated.ts` | generated, git-ignored |
