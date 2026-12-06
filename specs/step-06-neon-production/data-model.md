# Data Model: Step 06 Production Data Tools on Neon

**Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

Step 06 keeps step 05's design: the staging tables, the five third-normal-form tables, the company
in every key and the database's rules. See
[step 05's data model](../step-05-relational-databases/data-model.md). This file covers what
changes: two columns and an index on `orders`, row-level security on every table that holds
company rows, and the database roles.

Migrations `0001` to `0006` are copied unchanged. Their checksums match the ones recorded on the
`step-05` branch, which `step-06` was made from, so only `0007` to `0010` run there.

## The tables that hold company rows

All eight carry `org_id` in their primary key. Each gets row-level security in `0010`.

| Schema | Table | Primary key | The connector role may |
| --- | --- | --- | --- |
| `public` | `categories` | `(org_id, category_code)` | read |
| `public` | `products` | `(org_id, product_code)` | read |
| `public` | `customers` | `(org_id, customer_id)` | read |
| `public` | `orders` | `(org_id, order_id)` | read, add |
| `public` | `order_items` | `(org_id, order_id, product_code)` | read, add |
| `staging` | `flat_sales` | `(org_id, row_no)` | read |
| `staging` | `sales_1nf` | `(org_id, order_number, product_code)` | read |
| `staging` | `resolved_conflicts` | `(org_id, entity, entity_key, field, replaced_value)` | read |

`meta.schema_migrations` has no company. Only the owner can reach it.

## `public.orders`, changed by `0009`

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | `text` | part of the key, as in step 05 |
| `order_id` | `integer` | part of the key. New orders take the company's highest number plus one, under the company's lock (research R8) |
| `order_date` | `date` | `NOT NULL`. New orders: today in UTC by default, never in the future (checked by the tool) |
| `customer_id` | `integer` | `NOT NULL`, references `customers (org_id, customer_id)` |
| `created_by` | `text` | **new**. The person's ID from the verified token, for orders made through `create_order`. `NULL` for the 200 orders from the spreadsheet. `CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$')` |
| `created_at` | `timestamptz` | **new**. Added without a default, so the old orders keep `NULL`, then given `DEFAULT now()` for new rows |

- **Rule**: `CHECK ((created_by IS NULL) = (created_at IS NULL))`. An order has both, or neither.
- **Index**: `orders_org_id_order_date_idx (org_id, order_date)` is replaced by
  `orders_org_id_newest_idx (org_id, order_date DESC, order_id DESC)`, for paging (research R10).

`order_items` is unchanged. A line's `unit_price` is copied from `products.list_price` when the
order is made, inside the same transaction.

## Row-level security, added by `0010`

For each of the eight tables:

```sql
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.orders
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.orders FROM CURRENT_USER;
```

| Who | Held to the rules? |
| --- | --- |
| `stockroom_app` (the connector) | yes: no `BYPASSRLS`, and not a member of any role that has it |
| `matrix_writer` (tests only) | yes |
| `neondb_owner` on Neon | no: it has `BYPASSRLS` (research R5). `FORCE` holds any owner without it |
| `stockroom_owner` (the test owner) | no: it mirrors `neondb_owner` |

## The company setting

- **Name**: `app.tenant_id`, a custom setting that the policies read.
- **Set by**: `forTenant` only, as `SELECT set_config('app.tenant_id', $1, true)`, with the company
  from the verified token.
- **Lifetime**: the current transaction. Hyperdrive also resets a connection before reusing it.
- **When nothing is set**: `NULL`, or `''` after an earlier local set in the same session. Neither
  matches a row, so a query outside `forTenant` sees nothing (research R6).
- **The seed**: sets it twice in one transaction: first to the demo company to read, then to the
  target company to write (research R19).

## The roles

### `stockroom_app`: the connector (`0007`, password from `npm run db:connector`)

- **Attributes**: `LOGIN` (once the script gives it a password), `NOBYPASSRLS`, `NOSUPERUSER`,
  `NOCREATEDB`, `NOCREATEROLE`.
- **Setting**: `statement_timeout = '5s'`, so no statement can hang a call.
- **Rights**:
  - `CONNECT` on the database
  - `USAGE` on `public` and `staging`
  - `SELECT` on the eight tables
  - `INSERT` on `orders` and `order_items`
- **No**: `UPDATE`, `DELETE`, `TRUNCATE`, `CREATE`, the `meta` schema, or default privileges. A new
  table stays closed until a migration grants it.
- **Password**: random, sent as plain text (Neon refuses pre-hashed passwords), never printed.
  Stored only in the Hyperdrive configuration (step-06) and in `.env` (dev).

### `stockroom_reader`: retired by `0008`

`0008` revokes its table rights, the default privileges `0006` gave it, `USAGE` on both schemas and
`CONNECT`, and sets `NOLOGIN`. It stays on the `step-05` branch, which step 05's live server uses.

### `neondb_owner`: the owner

It runs the migrations, the seed and the password script, from the git-ignored `.env` (dev) and
`.env.live` (step-06). After `0010` it may no longer `TRUNCATE` the eight tables, unless it grants
that right back to itself.

## The migrations

| File | What it does |
| --- | --- |
| `0001` to `0006` | Step 05's, unchanged: the staging table, the three normal forms, the rules, the reader role |
| `0007_connector_role.sql` | Makes `stockroom_app` without a login and without bypass, gives it a 5 s statement timeout, and grants its rights |
| `0008_retire_reader.sql` | Takes away every right and the login of step 05's `stockroom_reader` |
| `0009_order_creator.sql` | Adds `created_by` and `created_at` to `orders`, with their rule, and swaps the paging index |
| `0010_row_level_security.sql` | Enables and forces row-level security with one policy on each of the eight tables, and revokes the owner's `TRUNCATE` |

Each file runs in one transaction with its record, as in step 05. A file that already ran can't be
changed. The numbers follow the order the stories write them in (tasks.md): the connector and the
reader with the connection (US1), the order columns with `create_order` (US3), and the rules last
(US4). So `step-06-dev` always gets them in number order.

## The page marker (not stored)

```text
<base64url of {"d":"2026-11-28","o":1187}>.<base64url of the 32-byte HMAC-SHA256>
```

The MAC covers the company, the filters (dates, customer number and product code) and the position.
The page size isn't covered, so it may change between pages. The marker is at most 200 characters,
and anything else is refused (research R9).

## Entity relationships

```mermaid
erDiagram
  categories ||--o{ products : groups
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : "is sold as"

  categories {
    text org_id PK
    text category_code PK
    text name UK
  }
  products {
    text org_id PK, FK
    text product_code PK
    text name UK
    text category_code FK
    numeric list_price
  }
  customers {
    text org_id PK
    int customer_id PK
    text name
    text email UK
    text city
  }
  orders {
    text org_id PK, FK
    int order_id PK
    int customer_id FK
    date order_date
    text created_by "new, nullable"
    timestamptz created_at "new, nullable"
  }
  order_items {
    text org_id PK, FK
    int order_id PK, FK
    text product_code PK, FK
    int quantity
    numeric unit_price "copied from list_price"
  }
```

## Rules and the requirements they meet

| Rule | Where | Requirement |
| --- | --- | --- |
| The company in every key | step 05's migrations | FR-025 |
| Row-level security forced, with one policy per table | `0010` | FR-021, SC-005 |
| The company set per transaction, from the token | `forTenant` | FR-022, FR-023, SC-008 |
| The connector role can't bypass, change the design or empty a table | `0007`, `0010` | FR-004, FR-005, SC-007 |
| The owner can't empty a table | `0010` | FR-025, SC-007 |
| The reader can't log in | `0008` | FR-009, SC-007 |
| A creator on every new order | `0009` and `create_order` | FR-018, SC-004 |
| A line's price copied in the same transaction | `create_order` | FR-016, SC-004 |
| Next number under a lock | `create_order` | FR-017, SC-004 |
