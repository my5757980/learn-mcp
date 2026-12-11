# Contract: the Tasks extension, and `generate_sales_report`

**Date**: 2026-12-10 | Wire rules: research R1, from the extension's version 2026-07-28.

## Declared capability

`server/discover` lists, beside the skills extension (step 10) and MCP Apps:

```json
{ "capabilities": { "extensions": { "io.modelcontextprotocol/tasks": {} } } }
```

A request "declares Tasks" when its `params._meta["io.modelcontextprotocol/clientCapabilities"]
.extensions["io.modelcontextprotocol/tasks"]` is an object. Only that request counts.

## `generate_sales_report` (any member or admin)

**Input** (a strict object; `org_id`, `user_id` or any other field is refused):

| Field | Type | Default | Rule |
| --- | --- | --- | --- |
| `start_month` | string `YYYY-MM` | January of the current UTC year | from `2000-01` |
| `end_month` | string `YYYY-MM` | the current UTC month | not after the current month; not before `start_month`; at most 24 months in all |

**Description** (for the model): builds a sales report for a period of whole months as an MCP task,
answering at once with a task handle the client follows; a period over 12 months asks the person to
confirm first; publishing still needs an admin's approval (`approve_report`); clients without Tasks
use `start_sales_report` and `get_report_status`.

**No `outputSchema`** (research R3). **Annotations**: `readOnlyHint: false`, `destructiveHint: false`,
`idempotentHint: false` (a new run every call), `openWorldHint: false`. **Screen**:
`_meta.ui.resourceUri` is the TaskStatus screen, linked with `registerAppTool` as step 09's tools are.

**Order of work**:

1. **Tasks not declared** → `isError: true`, "generate_sales_report runs as an MCP task, and this
   client didn't say it supports Tasks. Use start_sales_report, then get_report_status." (A
   2026-07-28 request never gets here: the gate answers it first, below.)
2. **The step 11 change limit** → step 11's refusal.
3. **The period** → `isError: true` naming the allowed periods, for example "end_month must be from
   2000-01 to 2026-12, not before start_month, and the period at most 24 months."
4. **More than 12 months without form elicitation declared** → `isError: true`, "This client can't
   show the confirmation a report over 12 months needs. Choose 12 months or fewer."
5. The run is saved `building`, with the period and the envelope, then its instance is created. A
   failed create marks the run `failed` and answers `isError: true`, as `start_sales_report` does.
6. **The handle**, only now that `tasks/get` finds the run and its instance:

```json
{ "resultType": "task",
  "taskId": "<orgId>-6f1c0b52-7d0e-4b8e-9a51-2f6a1d9c4e17",
  "status": "working", "statusMessage": "starting",
  "createdAt": "2026-12-11T09:00:00.000Z", "lastUpdatedAt": "2026-12-11T09:00:00.000Z",
  "ttlMs": null, "pollIntervalMs": 5000, "content": [] }
```

(`content: []` is added by the SDK; the extension's fields are as above.)

## The gate: `-32021` for a 2026-07-28 request without Tasks

Between the `/mcp` guard and the MCP handler. It acts only on `POST` with `Mcp-Method: tools/call`
and `Mcp-Name` = `generate_sales_report` (plain, or `=?base64?…?=`), reading a clone of a body of at
most 64 KiB. If the body's `params._meta` doesn't declare Tasks, it answers HTTP 400:

```json
{ "jsonrpc": "2.0", "id": 7,
  "error": { "code": -32021,
    "message": "generate_sales_report runs as an MCP task, and this client didn't say it supports Tasks. Use start_sales_report, then get_report_status.",
    "data": { "requiredCapabilities": { "extensions": { "io.modelcontextprotocol/tasks": {} } } } } }
```

Anything else, including a body it can't parse, goes on to the SDK unchanged.

## `tasks/get` (any member or admin of the task's company)

**Params**: `{ taskId: string }`. **Result**: `resultType: "complete"` and the task (data-model.md).

```json
{ "taskId": "…", "status": "working", "statusMessage": "reading orders, page 3 of 10",
  "createdAt": "…", "lastUpdatedAt": "…", "ttlMs": null, "pollIntervalMs": 5000 }
```

```json
{ "taskId": "…", "status": "input_required",
  "statusMessage": "waiting for the answer of the person who started it, until 2026-12-12 09:00 UTC",
  "inputRequests": { "confirm-period": { "method": "elicitation/create", "params": { "mode": "form",
    "message": "Build the sales report for 2025-01 to 2026-06? It covers 18 months and reads 12,345 orders.",
    "requestedSchema": { "type": "object",
      "properties": { "confirm": { "type": "boolean", "title": "Build this report",
        "description": "Yes builds the report. No cancels the task." } },
      "required": ["confirm"] } } } },
  "createdAt": "…", "lastUpdatedAt": "…", "ttlMs": null, "pollIntervalMs": 5000 }
```

```json
{ "taskId": "…", "status": "completed", "statusMessage": "report saved",
  "result": { "content": [{ "type": "text", "text": "Sales report for 2025-07 to 2026-06 (12 months): … An admin's approval publishes it (approve_report)." }],
    "structuredContent": { "run_id": "…", "task_id": "…",
      "period": { "start": "2025-07", "end": "2026-06", "months": 12 },
      "currency": "PKR", "summary": { "orders": 0, "units": 0, "revenue": "0.00", "months": [], "top_products": [], "top_customers": [] } } },
  "createdAt": "…", "lastUpdatedAt": "…", "ttlMs": null, "pollIntervalMs": 5000 }
```

- A failed run: `completed`, with `result: { content: [{ type: "text", text: <the run's error> }],
  isError: true }`.
- A cancelled run: `cancelled`, `statusMessage` = the reason.
- A job that stopped without recording why: `failed`, `error: { code: -32603, message: "The report's
  job stopped before it finished. Start a new report." }`, and the same words in `statusMessage`.

## `tasks/update` (only the person who started the task)

**Params**: `{ taskId: string, inputResponses: { [key]: response } }`. **Result**: the empty
acknowledgement, `resultType: "complete"`.

1. Find the task (as `tasks/get`); a caller other than its starter gets `-32602`.
2. No `confirm-period` key, a run not `awaiting_confirmation`, an answer already recorded, or a
   window that has ended (`answer_by`, though the job hasn't ended its wait yet): acknowledged,
   nothing changes.
3. `confirm-period` must be `{ action: "accept", content: { confirm: boolean } }`, or `decline` or
   `cancel` (research R9); any other shape gets `-32602`.
4. The answer is recorded (a conditional update; no row matched means acknowledged, nothing changes),
   then the `report-confirmation` event is sent. A failed send undoes the record and answers `-32603`.

## `tasks/cancel` (the person who started the task, or an admin)

**Params**: `{ taskId: string }`. **Result**: the empty acknowledgement.

1. Find the task; anyone else gets `-32602`.
2. A run in `building` or `awaiting_confirmation` becomes `cancelled` (with who and why), then its
   instance is terminated; a terminate error is logged, not answered (research R11). A run in any
   other state is acknowledged and not touched.

## Errors (all three methods)

| Case | Code | Message |
| --- | --- | --- |
| The request didn't declare Tasks | `-32021` | "Missing required client capability: io.modelcontextprotocol/tasks", with `data.requiredCapabilities` |
| Another company's, a malformed or an unknown task ID | `-32602` | "Task not found." (the same for all three cases) |
| An answer from someone other than the starter | `-32602` | "Only the person who started this report can answer its question." |
| A cancel from a member who didn't start it | `-32602` | "Only the person who started this report, or an admin of the company, can cancel it." |
| A malformed `confirm-period` answer | `-32602` | "The answer must accept with confirm true or false, or decline." |
| The company's database doesn't answer | `-32603` | "The sales database isn't reachable right now. Try again in a moment. (ref …)" |
| The answer's event couldn't be sent | `-32603` | "The answer couldn't reach the report's job. Send it again." |
| `Mcp-Name` missing or not the `taskId` | (the SDK) | HTTP 400, before any handler |

None of the three methods counts against the change limit. Each logs one JSON line: the company and
request first, then the method, `tasks_declared` and the outcome; never an email or a report figure.
