# Data Model: Step 07 Multi-Tenant MCP Servers and Databases

**Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

Step 06's sales tables, roles and policies carry over unchanged. This step adds:
- two tables in every tenant database
- a second tenant database
- cache entries in KV
- new uses of Better Auth's existing `invitation` table in D1
- the in-memory shapes of one request

## Tenant databases

| Database | Branches | Holds | Reached through |
| --- | --- | --- | --- |
| `neondb` (shared) | `step-07` (live), `step-07-dev` (development) | every shared-tier company's rows, and the `tenants` rows | Hyperdrive `learn-mcp-step-07`, binding `HYPERDRIVE` |
| `tenant_saffron` (dedicated) | the same two branches, one copy on each | only `saffron-retail`'s rows | Hyperdrive `learn-mcp-step-07-saffron`, binding `HYPERDRIVE_SAFFRON` |
| `stockroom_test`, `stockroom_test_saffron` | the local test server | the test companies | Miniflare's local Hyperdrive bindings |

Both databases get every migration, so both have the same tables, roles' rights and policies.

## New tables (migrations `0011` and `0012`, in every tenant database)

### `public.tenants` (migration `0011_tenants.sql`)

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | `text` primary key | `CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$')`, the same pattern as every other table |
| `tier` | `text NOT NULL` | `CHECK (tier IN ('shared', 'dedicated'))` |
| `database_binding` | `text` | null for `shared`; for `dedicated`, `^HYPERDRIVE_[A-Z0-9_]{1,40}$` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

- A table check ties the two: `(tier = 'shared' AND database_binding IS NULL) OR (tier =
  'dedicated' AND database_binding IS NOT NULL)`.
- Row-level security is enabled and forced, with the same `company_rows` policy as step 06's
  tables, so each company reads only its own row.
- `stockroom_app` gets `SELECT` only. As in `0010`, the owner revokes its own `TRUNCATE`.
- It is read only in the shared database. The dedicated database has the table too, because the
  migrations are the same, but it stays empty there.
- A company with no row is shared-tier.

### `public.company_settings` (migration `0012_company_settings.sql`)

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | `text` primary key | the company pattern |
| `currency` | `text NOT NULL DEFAULT 'PKR'` | `CHECK (currency IN ('PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR'))` |
| `fiscal_year_start` | `smallint NOT NULL DEFAULT 7` | `CHECK (fiscal_year_start BETWEEN 1 AND 12)` |
| `sales_threshold` | `numeric(14,2)` | null means not set; otherwise `CHECK (sales_threshold > 0)` |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `updated_by` | `text NOT NULL` | the person's ID, from the token (the user pattern) |

- Row-level security is enabled and forced, with `company_rows`. The owner revokes its own
  `TRUNCATE`.
- `stockroom_app` gets `SELECT` and `INSERT`, and `UPDATE` on (`currency`, `fiscal_year_start`,
  `sales_threshold`, `updated_at`, `updated_by`) only. No `DELETE`.
- A company with no row gets the defaults: PKR, July and no threshold.
- An update is one upsert in a write transaction: `INSERT … ON CONFLICT (org_id) DO UPDATE SET` the
  given columns, `updated_at = now()` and `updated_by`.

### The tables that hold company rows: now 10

Step 06's 8 (`categories`, `products`, `customers`, `orders`, `order_items`, `staging.flat_sales`,
`staging.sales_1nf`, `staging.resolved_conflicts`), plus `tenants` and `company_settings`. The data
matrix, the rules test and the query check cover all 10.

## Cache entries (KV namespace `learn-mcp-step-07-cache`, binding `CACHE`)

| Key (from `tenantKey`) | Value | Expires | Cleared by |
| --- | --- | --- | --- |
| `org:<orgId>:tier` | `{"tier":"shared"}` or `{"tier":"dedicated","binding":"HYPERDRIVE_SAFFRON"}` | 300 s | expiry only (tier moves are out of scope) |
| `org:<orgId>:settings` | `{"currency":"PKR","fiscal_year_start":7,"sales_threshold":null}` | 60 s (KV's shortest expiry, research R9) | `update_company_settings`, after its write commits |

- Reads use KV's default 60-second edge cache.
- No value holds rows, emails or secrets.

## D1 (Better Auth's tables, schema unchanged)

### `invitation`

Columns: `id`, `organizationId`, `email`, `role`, `status`, `expiresAt`, `createdAt`, `inviterId`.

| Field | This step's rule |
| --- | --- |
| `id` | made by Better Auth's adapter (opaque) |
| `email` | trimmed and lowercased |
| `role` | `member` or `admin` |
| `status` | `pending` → `accepted` (by the accept page) or `canceled` (by a newer invitation) |
| `expiresAt` | `createdAt` + 48 hours. A pending invitation past it is expired |
| `inviterId` | the admin's ID, from the token |

### `member` and `organization`

- Unchanged.
- `remove_member` deletes one `member` row of the token's company.
- Accepting an invitation adds one `member` row with the invitation's role.
- The dedicated company is an `organization` row with the fixed ID `saffron-retail`, the slug
  `saffron-retail` and the name "Saffron Retail Group" (made up). The setup script makes it, with
  one made-up admin.

## In memory, for one request

### `TenantContext` (`src/tenant.ts`; step 06's `Identity`, extended)

| Field | From |
| --- | --- |
| `orgId` | the token's `org_id` |
| `userId` | the token's `sub` |
| `role` | `member` or `admin`, read from D1 on this request |
| `tier` | `{ kind: "shared" }` or `{ kind: "dedicated", binding }`, from `tenants`, cached for 5 minutes; `{ kind: "unknown", reference }` when the lookup failed on this request (research R25) |
| `requestId` | `crypto.randomUUID()`, made by the guard |
| `clientId` | the token's `azp` (for logs) |

### `TenantConnection` (`src/sales/db.ts`; step 06's `TenantContext`, renamed)

`{ connectionString, orgId, mode }`, built only by the router.

### `TenantEnvelope` (`src/tenant.ts`)

`{ orgId, userId, requestId }`, made by `envelopeFor(ctx)`. Later steps will put it on queue
messages, Workflow params, tasks and events.

### Names

- `tenantKey(ctx, ...parts)` → `org:<orgId>:<part>[:<part>…]`. It needs at least one part, and each
  part must match `^[A-Za-z0-9_-]{1,64}$`.
- `tenantObjectName(ctx)` → `org:<orgId>:user:<userId>`.
- `tenantObjectName(ctx, "company")` → `org:<orgId>`.

## State: an invitation

```text
pending ──accept (signed-in email matches, before expiresAt)──► accepted
pending ──a new invitation for the same email and company──────► canceled
pending ──expiresAt passes──► (still pending, refused as expired)
```

## The seed

- **Shared database**: step 06's demo companies, as before.
- **Dedicated database**: the migrations load the demo company's rows there too (research R24). The
  same seed code copies them into `saffron-retail`, then `removeDemoCompany` deletes the demo
  company's rows, so the database holds only Saffron's.
- **Its `tenants` row** goes in the shared database, before any of its data is loaded.
