# Contract: the `generate_sales_report` Workflow

**Date**: 2026-12-09 | **Research**: [../research.md](../research.md) R2 to R11

- **Workflow**: `learn-mcp-step-13-sales-report`, binding `SALES_REPORT`, class `SalesReportWorkflow`
  in `src/reports/workflow.ts`, exported from `src/index.ts`. The README's name for the job,
  `generate_sales_report`, is the class's job; the Workflow's name carries the step number.
- **Instance ID**: `<orgId>-<runId>`, built only by `reportInstanceId` (R3).
- **Params**: `{ envelope: { orgId, userId, requestId }, runId, year }`, checked first (R4).
- **Every step**: `{ retries: { limit: 3, delay: "10 seconds", backoff: "exponential" }, timeout:
  "2 minutes" }`; every query through `resolveTier` and `withTenant` for the envelope's company only.

| # | Step | Reads | Writes | Returns | Safe to run again because |
| --- | --- | --- | --- | --- | --- |
| 1 | `start run` | the run; the year's order count | `step` while `building` | `{ orders, pages }` | the count is read again; the update only applies while `building` |
| 2 | `read orders page <n>` | 500 orders after `lastOrderId`, summed | `step` while `building` | `{ lastOrderId, orders, sums }` | a read by order number; the progress text is overwritten |
| 3 | `compute totals` | nothing | nothing | the report | pure: same input, same output |
| 4 | `save report` | the run, locked | lines (`ON CONFLICT DO NOTHING`); totals, `waiting`, `ready_at`, `approve_by` while `building` | `{ approveBy }` | the lines' key; the state condition |
| 5 | `wait for approval` | the event `report-approval` | nothing | `{ approverId }` | the platform keeps the first event |
| 6a | `publish report` | the run, locked; then, under the lock, both roles from D1 | `published` or `refused` while `approved` by that approver | `{ state, reason? }` | the state condition; a final run is returned as is |
| 6b | `record expiry` (on timeout) | the run, locked | `expired` while `waiting` or `approved` | `{ state }` | the state condition |
| — | `record failure` (steps 1 to 4 failed for good) | the run | `failed` with the error while `building` | `{ state }` | the state condition |

- **An event that isn't the claim's** (changed while building): `publish report` writes nothing and
  returns the run's state (`approved` by someone else, or `waiting` after an undone claim); the run
  then waits again (a second `wait for approval`, then `publish report`, told apart by index), for
  the time left to `approve_by`.
- **Not retried** (`NonRetryableError`): params that don't parse; the run isn't in the company's
  records (another company, or deleted); more than 200 pages.
- **Retried**: anything else, such as `DatabaseUnavailableError`, a D1 error, a timeout.
- **Output** of a finished instance: `{ runId, state }`, nothing more (no report data in the
  instance after it ends).
- **Logs**: one JSON line per step outcome with `org`, `request`, `run`, `step`, `attempt` and
  `event`, never a person's email, a token or report figures.
