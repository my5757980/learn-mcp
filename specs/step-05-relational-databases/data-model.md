# Data Model: Step 05 Relational Databases

The database has three schemas:
- `staging` holds the spreadsheet as it arrived, and its first-normal-form version.
- `public` holds the five normalized business tables.
- `meta` holds the migration records, which the server's account can't see.

Sign-in data stays in D1, as in step 04 (unchanged; see `specs/step-04-auth/data-model.md`).

Every business row carries `org_id`, the company from step 04. Every primary key and every foreign
key includes it. Every `org_id` must match `^[A-Za-z0-9_-]{1,64}$`, the safe ID pattern of
`src/tenant.ts`. The demo company is `stockroom-demo`.

## The facts and what they depend on

These functional dependencies drive the design (research R7 and R8):

| Depends on | Facts |
| --- | --- |
| order number + product code (the line) | quantity, unit price paid |
| order number | order date, customer email |
| customer email | customer name, customer city |
| product code | product name, category code, current list price |
| category code | category name |

- **First normal form**: one value per cell. The line key is `(org_id, order_number,
  product_code)`.
- **Second normal form**: nothing depends on only part of that key. The order facts move to
  `orders` and the product facts to `products`.
- **Third normal form**: nothing depends on a non-key column. The customer facts move to
  `customers` and the category name to `categories`.
- **A copy on purpose**: `order_items.unit_price` repeats the catalog price as it was at the time
  of sale, so an old order never changes when `products.list_price` changes.

## `staging.flat_sales` (migration 0001)

The spreadsheet, one row per order line, as it arrived. A list column can hold several values
separated by `; `, which breaks first normal form on purpose.

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null, safe ID pattern |
| `row_no` | integer | not null; the spreadsheet row |
| `order_number` | integer | not null |
| `order_date` | date | not null |
| `customer_name`, `customer_email`, `customer_city` | text | not null |
| `product_code`, `product_name`, `category_code`, `category_name` | text | not null; may hold a list |
| `unit_price`, `quantity` | text | not null; may hold a list |

**Key**: `(org_id, row_no)`.

## `staging.sales_1nf` (migration 0002)

The same lines in first normal form, one product per row, typed.

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `order_number` | integer | not null |
| `order_date` | date | not null |
| `customer_name`, `customer_email`, `customer_city` | text | not null; the email is in lower case |
| `product_code`, `product_name`, `category_code`, `category_name` | text | not null |
| `unit_price` | numeric(12,2) | not null, `>= 0` |
| `quantity` | integer | not null, `> 0` |
| `source_row` | integer | not null; the `flat_sales.row_no` it came from |

**Key**: `(org_id, order_number, product_code)`.

## `staging.resolved_conflicts` (migrations 0003 and 0004)

Every value the "most recent order wins" rule replaced (FR-011).

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `entity` | text | `customer`, `product` or `category` |
| `entity_key` | text | the email, product code or category code |
| `field` | text | for example `city`, `name` or `category_code` |
| `kept_value`, `replaced_value` | text | not null |
| `rows_affected` | integer | `> 0` |

**Key**: `(org_id, entity, entity_key, field, replaced_value)`.

## `public.categories` (migration 0004)

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `category_code` | text | not null |
| `name` | text | not null, not blank |

**Keys**: primary key `(org_id, category_code)`, unique `(org_id, name)`.

## `public.products` (0003, finished in 0004)

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `product_code` | text | not null |
| `name` | text | not null, not blank |
| `category_code` | text | not null |
| `list_price` | numeric(12,2) | not null, `>= 0`; today's catalog price |

**Keys**: primary key `(org_id, product_code)`, unique `(org_id, name)`, foreign key
`(org_id, category_code)` → `categories`. Migration 0005 adds two products that have never been
sold.

## `public.customers` (migration 0004)

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `customer_id` | integer | not null; numbered in email order within each company |
| `name` | text | not null, not blank |
| `email` | text | not null, lower case, contains `@` |
| `city` | text | not null, not blank |

**Keys**: primary key `(org_id, customer_id)`, unique `(org_id, email)`. The same email in two
companies is two customers.

## `public.orders` (0003, finished in 0004)

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `order_id` | integer | not null; the spreadsheet's order number |
| `customer_id` | integer | not null |
| `order_date` | date | not null |

**Keys**: primary key `(org_id, order_id)`, foreign key `(org_id, customer_id)` → `customers`.

**Indexes**: `(org_id, order_date)` and `(org_id, customer_id)`.

## `public.order_items` (migration 0003)

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | text | not null |
| `order_id` | integer | not null |
| `product_code` | text | not null |
| `quantity` | integer | not null, `> 0` |
| `unit_price` | numeric(12,2) | not null, `>= 0`; the price paid, kept on purpose |

**Keys**: primary key `(org_id, order_id, product_code)`, foreign keys `(org_id, order_id)` →
`orders` and `(org_id, product_code)` → `products`.

**Index**: `(org_id, product_code)`.

No foreign key cascades, so nothing can be deleted by accident. This step deletes nothing anyway.

## `meta.schema_migrations` (made by the runner)

| Column | Type | Rules |
| --- | --- | --- |
| `name` | text | primary key, such as `0003_second_normal_form.sql` |
| `checksum` | text | not null; the file's SHA-256, in hex |
| `applied_at` | timestamptz | not null, default `now()` |

## The role `stockroom_reader` (migration 0006 and `npm run db:reader`)

- `NOLOGIN` until `npm run db:reader` gives it `LOGIN` and a generated password.
- `CONNECT` on the database, and `USAGE` on `public` and `staging`.
- `SELECT` on every table in both schemas, now and in future, through default privileges.
- `default_transaction_read_only = on`.
- No access to `meta`, and no membership in `neon_superuser`.

## The migrations

| File | What it does |
| --- | --- |
| `0001_staging_flat_sales.sql` | creates `staging` and `flat_sales`, and loads the demo year (generated, R7) |
| `0002_first_normal_form.sql` | checks the list lengths, then splits the lists into `staging.sales_1nf` |
| `0003_second_normal_form.sql` | creates `products`, `orders`, `order_items` and `resolved_conflicts` |
| `0004_third_normal_form.sql` | creates `categories` and `customers`, and moves the customer and category facts there |
| `0005_catalog_and_descriptions.sql` | adds two never-sold products, the table descriptions and the last checks |
| `0006_reader_role.sql` | creates `stockroom_reader` and its read-only grants |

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
  }
  order_items {
    text org_id PK, FK
    int order_id PK, FK
    text product_code PK, FK
    int quantity
    numeric unit_price
  }
```

## Rules and the requirements they meet

| Rule | Requirement |
| --- | --- |
| The company in every key and every foreign key | FR-008, SC-003, SC-005 |
| Not null, not blank, `quantity > 0`, prices `>= 0`, email shape | FR-009, SC-003 |
| Unique email, category name and product name, within a company | FR-009, SC-003 |
| `order_items.unit_price`, separate from `products.list_price` | FR-010, SC-004 |
| `resolved_conflicts`, filled by the "most recent order wins" rule | FR-011, SC-006 |
| Two never-sold products | FR-012 |
| `meta.schema_migrations` with checksums | FR-005, SC-001 |
| `stockroom_reader`: read-only, no `meta` access | FR-014, SC-007 |
