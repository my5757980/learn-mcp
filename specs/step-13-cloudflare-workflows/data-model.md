# Data Model: Step 13 Durable Jobs with Cloudflare Workflows

**Date**: 2026-12-09 | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

One Neon migration, `db/migrations/0017_sales_reports.sql`, applied to every tenant database (the
shared one and Saffron's), as every migration since step 7 is. Nothing new in D1 or KV.

## Table `sales_reports`: one row per run

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | the company; `^[A-Za-z0-9_-]{1,64}$` |
| `run_id` | uuid | made by `start_sales_report` |
| `report_year` | integer | 2000 to 2100 (the tool also caps it at the current UTC year) |
| `created_by` | text | the person who started it; same pattern as `org_id` |
| `request_id` | text | the request that started it (1 to 64 characters, no control characters) |
| `state` | text | `building`, `waiting`, `approved`, `published`, `refused`, `expired`, `failed` |
| `step` | text | what the run is doing now, for status ("reading orders, page 3 of 10"); up to 100 characters |
| `error` | text | for `failed` only: a short reason that says what to do next; up to 300 characters |
| `orders`, `units` | integer | the year's totals, set by `save report` |
| `revenue_cents` | bigint | the year's revenue in whole cents, set by `save report` |
| `created_at` | timestamptz | default `now()` |
| `ready_at` | timestamptz | when the report was saved |
| `approve_by` | timestamptz | `ready_at` + 7 days |
| `approved_by`, `approved_at` | text, timestamptz | set together by `approve_report`'s claim |
| `refusal_reason` | text | for `refused` only; one of the three reasons in R11 |
| `published_at` | timestamptz | for `published` only |
| `ended_at` | timestamptz | when it reached `published`, `refused`, `expired` or `failed` |

- **Key**: `PRIMARY KEY (org_id, run_id)`.
- **Index**: `(org_id, created_at DESC)` for "the company's latest run".
- **Checks**: the totals are set exactly when the state is past `building` (or `failed` after the
  save); `approved_by`/`approved_at` both or neither; `refusal_reason` exactly when `refused`;
  `error` exactly when `failed`; `published_at` exactly when `published`; `ended_at` exactly when the
  state is final.

## Table `sales_report_lines`: the report's lines

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | the company |
| `run_id` | uuid | the run |
| `kind` | text | `month`, `product` or `customer` |
| `line_key` | text | `2026-03`, a product code, or a customer number as text |
| `label` | text | the month's name, the product's name, or the customer's name (up to 200 characters) |
| `orders`, `units` | integer | ≥ 0 |
| `revenue_cents` | bigint | ≥ 0 |

- **Key**: `PRIMARY KEY (org_id, run_id, kind, line_key)`, so saving twice adds nothing
  (`ON CONFLICT DO NOTHING`).
- **Foreign key**: `(org_id, run_id)` → `sales_reports`.
- Every month of the year has a line, with zeros when it had no orders. Products and customers have a
  line only when they sold in that year.

## Row-level security and grants

Both tables, as every business table since step 6:

```sql
ALTER TABLE public.sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.sales_reports FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.sales_reports FROM CURRENT_USER;
```

The connector role `stockroom_app` gets only what the code needs:

- `sales_reports`: `SELECT`, `INSERT`, and `UPDATE` of `state, step, error, orders, units,
  revenue_cents, ready_at, approve_by, approved_by, approved_at, refusal_reason, published_at,
  ended_at`. No `DELETE`.
- `sales_report_lines`: `SELECT`, `INSERT`. No `UPDATE`, no `DELETE`.

The shared table lists in the tests (`test/helpers/company-tables.ts`) gain both tables, so the
data-matrix, row-level-security and connector-role suites cover them.

## States

```text
building ──save report──▶ waiting ──approve_report (claim)──▶ approved ──publish report──▶ published
   │                         │   ▲                                │
   │                         │   └──── send failed: claim undone ─┤
   │                         │                                    └── rights lost ──▶ refused
   │                         └── 7 days, no approval ──▶ expired (also from approved if no event arrived)
   └── a step failed for good, or the run couldn't be started ──▶ failed
```

| State | Means | Who sets it |
| --- | --- | --- |
| `building` | the report's steps are running | `start_sales_report`; `start run` |
| `waiting` | the report is saved and waits for an admin, until `approve_by` | `save report`; `approve_report` when its send fails |
| `approved` | an admin approved it; the run is about to re-check and publish | `approve_report` |
| `published` | the company's report for that year | `publish report` |
| `refused` | a right was lost before publishing; never published | `publish report` |
| `expired` | nobody approved it within 7 days | `record expiry` |
| `failed` | a step failed for good, or the run couldn't be started | `record failure`; `start_sales_report` |

Final states: `published`, `refused`, `expired`, `failed`. Every transition is a conditional
`UPDATE ... WHERE state = <the state it leaves>`, so a step that runs twice changes nothing the
second time.

## The run's params (not stored by the server)

```ts
{ envelope: { orgId: string; userId: string; requestId: string }; runId: string /* uuid */; year: number }
```

Checked with a strict Zod schema at the start of `run()`.

## The event

```ts
{ type: "report-approval", payload: { approverId: string } }
```

`publish report` accepts it only if `approverId` equals the run's `approved_by`.

## A page's result (the Workflow's saved step result)

```ts
{ lastOrderId: number; orders: number; sums: Array<{ kind: "month" | "product" | "customer"; key: string; label: string; orders: number; units: number; cents: number }> }
```

A few kilobytes per page, far below the 1 MiB limit.
