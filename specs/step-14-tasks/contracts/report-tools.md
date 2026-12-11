# Contract: the fallback tools and the TaskStatus screen

**Date**: 2026-12-10 | Step 13's contract: `specs/step-13-cloudflare-workflows/contracts/mcp-tools.md`.

The three step 13 tools stay for clients without Tasks, on the same runs (FR-021, FR-022).

## `start_sales_report` (unchanged for its callers)

- Input, output, text, limit and hints as in step 13: `{ year? }` from 2000 to the current year, and
  `{ run_id, year, state: "building" }`.
- Inside: the run's period is January to December of that year, so it never asks a question.

## `get_report_status` (any member or admin)

Input unchanged: `{ run_id? }`, the company's latest run when left out. The output gains fields and
states; everything else stays as in step 13.

| Field | Change |
| --- | --- |
| `state` | adds `awaiting_confirmation` and `cancelled` |
| `year` | now `int` or `null`: the calendar year when the period is January to December of one year, otherwise `null` |
| `task_id` | new: the run's task handle, so a client with Tasks can follow any run, however it started |
| `period` | new: `{ start: "YYYY-MM", end: "YYYY-MM", months }` |
| `progress` | new: `{ pages_read, pages_total }` while building, otherwise `null` |
| `answer_by` | new: the end of the answer window while `awaiting_confirmation`, otherwise `null` |
| `cancel_reason` | new: the reason when `cancelled`, otherwise `null` |
| `summary` | the period's totals and each month of the period (was: the year's 12 months) |

Text for the new states:

- `awaiting_confirmation`: "Report `<run id>` for 2025-01 to 2026-06 is waiting for the answer of the
  person who started it, until 2026-12-12 09:00 UTC. It covers 18 months and reads 12,345 orders."
- `cancelled`: "Report `<run id>` for 2025-01 to 2026-06 was cancelled: <reason>. Start a new report
  to try again."

A run for a calendar year keeps step 13's words ("for 2026"). The check of the instance for a run
that stopped on its own covers `awaiting_confirmation` as well as `building` and `approved`.
`_meta.ui.resourceUri` now links the TaskStatus screen.

## `approve_report` (admins only)

Unchanged: it approves any run that is `waiting`, however it started, and publishing re-checks the
approver and the starter as in step 13.

## The TaskStatus screen

- **Resource**: `task-status`, served at its build's `ui://stockroom/task-status-<hash>.html` address
  by `registerScreens`, the same to every company and person, holding no data, with no CSP domains,
  like step 09's three screens.
- **Linked from**: `generate_sales_report` and `get_report_status`.
- **What it shows**:
  - a tool result with `summary`: the report (period, totals, months, top products, top customers),
    in the company's currency;
  - a run in progress (`building` or `awaiting_confirmation`): the state, the step, a bar from
    `progress`, and the answer window; it calls `get_report_status` with that `run_id` every 3
    seconds through the MCP Apps bridge until the report is saved or the run ends;
  - a task handle (a host that draws the screen when the task starts): it takes the run ID from the
    handle's last 36 characters and follows `get_report_status` the same way;
  - `cancelled` or `failed`: the reason or the error.
- **Look**: the host's theme and step 09's shared styles; small payloads, nothing fetched from the
  network.
