# Data Model: Step 12 Background Work with Queues

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Research**: [research.md](research.md)

Step 12 adds two business tables in Neon, in every tenant database (migration
`db/migrations/0016_order_imports.sql`), and one message format that is never stored by the server.
Orders are step 05's tables, unchanged.

## `public.imports`: one CSV handed in by one admin

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | The company; the step 7 ID pattern. Part of the key. |
| `import_id` | uuid | Made by the tool (`crypto.randomUUID()`). Part of the key. |
| `created_by` | text | The admin who started it, from the verified token; the step 7 ID pattern. |
| `request_id` | text | The request that started it, for tracing. |
| `status` | text | `queued`, `running`, `finished`, `stopped` or `failed`. |
| `rows_total` | integer | 1 to 1,000: the rows queued. |
| `batches_total` | integer | 1 to 20. |
| `stop_reason` | text | Set only when `status` is `stopped` or `failed`; at most 200 characters, no control characters. |
| `created_at` | timestamptz | Default `now()`. |
| `finished_at` | timestamptz | Set when every row is recorded, or when the import fails. |

- Key `(org_id, import_id)`. Index `(org_id, created_by, created_at DESC)` for "my latest import".
- Checks: `stop_reason` is set exactly when the status is `stopped` or `failed`. `finished_at` is set
  when the status is `finished` or `failed`, never while it is `queued` or `running`, and for
  `stopped` once every row is recorded.

### States

```text
            first batch recorded         every row recorded
  queued ───────────────────────► running ──────────────────► finished
    │  │                            │
    │  └──── starter removed ───────┴──► stopped ──(every row recorded)──► stopped, finished_at set
    │        or demoted
    └──── the send failed ─────────────► failed (finished_at set)
```

- `queued`: no row recorded yet. `running`: some rows recorded.
- `finished`: every row recorded, done or failed. Final.
- `stopped`: a batch found the starter no longer a member, or no longer an admin. Final: later
  batches only record their rows as failed with the same reason.
- `failed`: the batches couldn't be queued. Final: its batches write nothing.

## `public.import_rows`: what happened to one row

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | The company. |
| `import_id` | uuid | The import; `(org_id, import_id)` references `imports`. |
| `row_number` | integer | The line in the file, 2 or more (the header is line 1). |
| `outcome` | text | `done` or `failed`. |
| `order_id` | integer | Set exactly when `outcome` is `done`; `(org_id, order_id)` references `orders`. |
| `reason_code` | text | Set exactly when `outcome` is `failed`; one of the codes below. |
| `reason` | text | Set exactly when `outcome` is `failed`; at most 300 characters, no control characters. |
| `recorded_at` | timestamptz | Default `now()`. |

- Key `(org_id, import_id, row_number)`: a row is recorded at most once per import (research R8).

### Reason codes

| Code | When | Reason shown (examples) |
| --- | --- | --- |
| `values` | The row didn't have four values | "has 3 values; a row needs 4: order_date, customer_id, product_code and quantity" |
| `quote` | A quote wasn't closed on its line | "has a quote that isn't closed" |
| `long` | A value was over 100 characters | "has a value of 5,321 characters; no value can be longer than 32" |
| `order_date` | Not a real date written YYYY-MM-DD | `create_order`'s date message |
| `future_date` | After today in UTC | "order_date 2027-01-05 is after today (2026-12-09, UTC)" |
| `customer_id` | Not a customer number | `create_order`'s customer message |
| `product_code` | Not a product code | `create_order`'s product message |
| `quantity` | Not a whole number from 1 to 1,000 | `create_order`'s quantity message |
| `unknown_customer` | Not one of this company's customers | "customer 99 isn't one of this company's customers" |
| `unknown_product` | Not in this company's catalog | "product P-99 isn't in this company's catalog" |
| `stopped` | The import was stopped | the import's `stop_reason` |
| `gave_up` | The dead-letter queue | "couldn't be imported after 4 tries: the database didn't answer. Import this row again." |

A value quoted back in a reason is cut to 40 characters and its control characters removed. Another
company's customer or product gets the same reason as one that exists nowhere.

### Stop reasons

- "The person who started this import is no longer a member of this company."
- "The person who started this import is no longer an admin of this company."
- `failed`: "The import couldn't be queued."

## Rules shared by both tables

As migrations 0010 to 0015:

- Row-level security enabled and forced, one `company_rows` policy on each table:
  `org_id = current_setting('app.tenant_id', true)` in `USING` and `WITH CHECK`.
- The owner's `TRUNCATE` revoked.
- The connector role `stockroom_app` may:
  - read and add imports, and change only `status`, `stop_reason` and `finished_at`;
  - read and add `import_rows`, but never change or delete one.
- Neither table is dropped or rewritten by a later step without a migration.

The two tables join the shared lists in `test/helpers/company-tables.ts` and
`test/connector-role.test.ts`, so the existing data-matrix, row-level-security and connector-role
tests cover them. `describe_schema` gains them in its row counts (`src/sales/schema-info.ts`).

## The queue message (not stored by the server)

One message per batch of up to 50 rows. The exact schema is in
[contracts/order-import-queue.md](contracts/order-import-queue.md).

- `v`: 1.
- `envelope`: `{ orgId, userId, requestId }` from `envelopeFor(ctx)`.
- `import_id`, `batch` (1 to 20), `batches` (1 to 20).
- `rows`: 1 to 50 rows, each with its `row` number and either the four values as text or a `problem`
  (`values`, `quote` or `long`) with a short detail. Row numbers are unique within the import.

## Who may do what

| Action | Who | Checked where |
| --- | --- | --- |
| Start an import | An admin of the company | The tool, from the request's role (read from D1 on every request) |
| Write a batch's orders | The import's starter, still an admin | The consumer, from D1, right before the write transaction |
| Record a stop or failed rows | The consumer, for the envelope's company only | Row-level security on the company from the envelope |
| Read an import's status | Its starter, in the same company | The status tool: `created_by` and row-level security |
