# Contract: the three report tools

**Date**: 2026-12-09 | **Spec**: [../spec.md](../spec.md) | **Research**: [../research.md](../research.md)

Every input is a strict Zod 4 object: an unknown field (such as `org_id` or `user_id`) is refused.
The company and the person come only from the verified token (step 7). Each tool returns a short text
and structured content.

## `start_sales_report`

- **Who**: any member or admin of the connection's company.
- **Input**: `{ year?: integer }`: 2000 to the current year in UTC; none means the current year.
- **Order of checks**: the step 11 change limit (one change), the year, then save and start (R12).
- **Output** (`structuredContent`):

  ```json
  { "run_id": "uuid", "year": 2026, "state": "building" }
  ```

  Text: "Report `<run_id>` for 2026 started. It is built in the background, usually within a minute
  or two, then waits for an admin's approval. Ask for its progress with get_report_status."
- **Errors** (recoverable, `isError: true`, text says what to do):
  - over the change limit: "Try again in N seconds" (step 11's wording);
  - a year out of range: "year must be from 2000 to 2026";
  - the job couldn't be started: "Report `<run_id>` couldn't be started, so it was marked failed. Try
    again."
- **Hints**: readOnly false, destructive false, idempotent false, openWorld false.

## `get_report_status`

- **Who**: any member or admin; the company's runs, whoever started them.
- **Input**: `{ run_id?: uuid }`: none means the company's latest run.
- **Output** (`structuredContent`):

  ```json
  {
    "run_id": "uuid", "year": 2026, "state": "waiting",
    "step": "waiting for an admin's approval",
    "started_by_you": true, "started_at": "2026-12-09T14:02:11Z",
    "approve_by": "2026-12-16T14:03:40Z",
    "error": null, "refusal_reason": null,
    "approved_at": null, "published_at": null,
    "summary": {
      "orders": 812, "units": 4210, "revenue": "1234567.50",
      "months": [{ "month": "2026-01", "orders": 70, "units": 350, "revenue": "101200.00" }],
      "top_products": [{ "product_code": "P-07", "name": "...", "units": 300, "revenue": "525000.00" }],
      "top_customers": [{ "customer_id": 12, "name": "...", "orders": 30, "revenue": "88000.00" }]
    }
  }
  ```

  - `summary` is present once the report is saved: all 12 months, the top 5 products and top 5
    customers by revenue. Money is a decimal string with two places.
  - `started_by_you` instead of the starter's ID, so no person ID or email is shown.
  - Text: one or two sentences for the state, then the summary's totals, best month, and top 3
    products and customers. For `waiting`: "An admin of this company has to approve it with
    approve_report, by <date>."
- **Not found**: another company's run, an unknown ID, or no runs yet: "No report run with that ID in
  this company." (or "No report runs yet in this company."), with `isError: true` and no
  structured run, the same for every case. (Changed while building: the SDK refuses a result that
  isn't an error and has no structured content from a tool with an output schema; step 12's
  `get_import_status` does the same.)
- **Currency**: `currency` gives the company's currency, as every tool that shows amounts does
  (FR-026); the text writes amounts with commas and the currency ("28,000.00 PKR").
- **Hints**: readOnly true, destructive false, idempotent true, openWorld false.

## `approve_report`

- **Who**: admins only. A member: "Only company admins can approve reports. Your role in this company
  is member." (as step 12's admin tools say it).
- **Input**: `{ run_id: uuid }`: required.
- **Order of checks**: the change limit (one change), the role, the run in the company, its state,
  the claim, the send (R11).
- **Output** (`structuredContent`): `{ "run_id": "uuid", "state": "approved" }`. Text: "Approved.
  Report `<run_id>` is re-checked and published in a few seconds; ask get_report_status to see it."
- **Answers that change nothing** (`isError: false`, structured state given):
  - `building`: "The report isn't ready yet. Check get_report_status and approve it once it says it
    is waiting.";
  - `approved` or `published`: "Report `<run_id>` is already approved." / "already published.";
  - `refused`, `expired`, `failed`: "Report `<run_id>` has ended (<state>): <reason>. Start a new
    report to try again." For `failed` the reason is the run's error as it is, which already says
    what to do next.
- **Errors** (recoverable): over the change limit; the approval couldn't reach the run (the claim is
  undone): "Couldn't reach the run. Try again."
- **Not found**: as `get_report_status`.
- **Hints**: readOnly false, destructive false, idempotent true, openWorld false.
