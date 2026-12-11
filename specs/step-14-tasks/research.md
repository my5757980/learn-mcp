# Research: Step 14 Long-Running Work with Tasks

**Date**: 2026-12-10 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

Sources, all read on 2026-12-10:

- The Tasks extension's specification and schema for version 2026-07-28, from its repository
  (`modelcontextprotocol/ext-tasks`: `specification/2026-07-28/tasks.md` and
  `schema/2026-07-28/schema.ts`), and its TypeScript package's README and docs.
- The extensions client support matrix (`modelcontextprotocol.io/extensions/client-matrix`).
- The installed MCP SDK, `@modelcontextprotocol/server` and `/client` 2.4.0, read in step 13's
  `node_modules` (the functions are named below).
- Cloudflare's Workflows docs through Context7 (the Workers API page: `terminate()`, `status()`).
- The local Workflows runtime in `miniflare` (its `terminate`), as step 13's tests use it.

## R1. What the Tasks extension asks of a server (version 2026-07-28)

**Decision**: implement exactly this, and nothing from the older 2025-11-25 tasks:

- **Declaring it.** The server lists `io.modelcontextprotocol/tasks: {}` under
  `capabilities.extensions` in its `server/discover` answer. A client declares it **on each request**,
  in `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions`.
- **Who decides.** Only `tools/call` can become a task, and the server decides per request. It
  **must not** return a task to a request that didn't declare the extension. If it can't serve such a
  request without a task, it **must** answer with JSON-RPC error `-32021` (Missing Required Client
  Capability), with `data.requiredCapabilities.extensions["io.modelcontextprotocol/tasks"] = {}`.
- **The handle.** `CreateTaskResult` is flat: `resultType: "task"`, `taskId`, `status`,
  `statusMessage?`, `createdAt`, `lastUpdatedAt`, `ttlMs` (integer or `null`), `pollIntervalMs?`. It
  **must not** be returned before `tasks/get` would find the task.
- **Statuses.** `working`, `input_required`, `completed`, `failed`, `cancelled`; the last three are
  final. `failed` is only for a JSON-RPC error, with an `error` field. A tool result with
  `isError: true` makes the task `completed`, with that result in `result`.
- **`tasks/get {taskId}`** answers `resultType: "complete"` and the task: with `inputRequests` when
  `input_required`, with `result` when `completed`, with `error` when `failed`.
- **`tasks/update {taskId, inputResponses}`** answers an empty acknowledgement. Responses for keys
  that aren't outstanding are ignored. Each `inputRequests` key is used once in a task's life.
- **`tasks/cancel {taskId}`** answers an empty acknowledgement. Cancelling is cooperative and
  eventually consistent; `notifications/cancelled` is not used for tasks.
- **Errors.** An unknown task ID gets `-32602` (a must for `tasks/get`, a should for the other two).
- **The HTTP header.** For the three task methods the client sends `Mcp-Name: <taskId>`.
- **Security.** Task IDs must be unguessable, and every task request must be authorised.
- **Not in this version**: no `tasks/list` ("a server cannot leak the existence of one caller's tasks
  to another") and no `tasks/result`. Status notifications (`subscriptions/listen`) are optional;
  this step doesn't offer them, and clients poll (events are step 15).

**Rationale**: the README asks for the extension, and this is its current version. The spec's words
"listing tasks" (FR-019, User Story 6) came from the older version and are removed (plan.md).

**Alternatives**: the 2025-11-25 core tasks (`params.task`, `tasks/result`, `tasks/list`,
`execution.taskSupport`): removed from the core spec in 2026-07-28, so not used.

## R2. Client support, and how to see it live

**Decision**: don't assume any client's support; log it and record it.

- The README's note: Tasks is generally available in Claude and Claude Code for Pro, Max and Ultra
  plans since 24 November 2026, still rolling out to Team and Enterprise.
- The client support matrix, read as text on 2026-12-10, shows no value in the Tasks cells for
  Claude or ChatGPT. Its MCP Apps cells for Claude are empty too, though Claude shows MCP Apps, so
  the page marks support with icons that the text loses. The learner reads the page in a browser
  during the live step and writes what it says, with the date, in NOTES.md.
- The server logs one JSON line per `generate_sales_report` call and per task request, with
  `tasks_declared: true|false` and the protocol era (company and request fields first, as every log
  line since step 07, never an email). `wrangler tail` during the live checks shows what each client
  really declared.

**Rationale**: support depends on the plan, the client and its protocol version; only a live call
shows it.

**Alternatives**: trusting the announcement alone (it doesn't cover ChatGPT, or the learner's plan).

## R3. What the installed SDK (2.4.0) gives, and what it doesn't

**Decision**: build the extension's server side from the SDK's public pieces; add no package.

Read in the SDK's code:

- **Custom methods.** `server.server.setRequestHandler(method, { params, result }, handler)` takes
  Zod schemas for a method outside the spec. `tasks/get` and `tasks/cancel` are allowed this way
  (`isExtensionReusedRequestMethod`: the extension re-defines them); `tasks/update` is a
  consumer-owned method. `assertRequestHandlerCapability` has no rule for `tasks/*`. A handler's
  thrown `ProtocolError` reaches the client as that JSON-RPC error.
- **Declaring the capability.** `server.server.registerCapabilities({ extensions: { … } })` before
  the server connects, as the SDK's own `SkillsExtension.attach` does. `mergeCapabilities` merges
  one level deep, so the skills extension (step 10) and the tasks extension are both listed.
- **The caller's declaration.** A handler reads the request's envelope from `ctx.mcpReq.envelope`,
  including `io.modelcontextprotocol/clientCapabilities` (the SDK's
  `CLIENT_CAPABILITIES_META_KEY`). There is no built-in per-method requirement for `tasks/*`
  (`REQUIRED_CLIENT_CAPABILITIES_BY_METHOD` is empty), so the handlers check it themselves.
- **`Mcp-Name`.** The SDK's HTTP entry already refuses a `tasks/get`, `tasks/update` or
  `tasks/cancel` whose `Mcp-Name` header is missing or differs from `params.taskId`
  (`validateStandardRequestHeaders`, `MCP_NAME_HEADER_SOURCE`). The handlers don't repeat it.
- **A tool may return a task handle.** `McpServer`'s `tools/call` passes the handler's object
  through: the 2026 codec's `projectCallToolResult` keeps every field, the server adds
  `content: []` (`normalizeContentlessToolResult`), the 2026 result schema is a loose object whose
  `resultType` is any string, and a `resultType` other than `"complete"` is sent as it is. **The tool
  must not declare an `outputSchema`**: `validateToolOutput` refuses a result without
  `structuredContent` from a tool that has one.
- **A tool can't return a JSON-RPC error.** `McpServer` turns every error a tool throws into an
  `isError: true` result, except URL elicitation's. So `-32021` can't come from the tool (R4).
- **No server helper for 2026 tasks.** `@modelcontextprotocol/ext-tasks` 0.2.3 is "client and
  protocol support": a client session (`createTaskSessionFromClient`, which needs a raw dispatcher
  for 2026 servers) and a receiver for 2025-11-25 tasks. Nothing in it serves 2026 tasks.
- **The SDK client refuses a task handle**: `decodeResult` answers `UnsupportedResultType` for
  `resultType: "task"`. The tests use a small raw helper for task calls (R14).

**Rationale**: the pieces are public and few; one new package for a client the server doesn't need
would add risk.

**Alternatives**: `@modelcontextprotocol/ext-tasks` (client side only); reaching into the SDK's
private handler map to wrap `tools/call` (`_getRequestHandler` is protected and could change in any
release).

## R4. Telling a client that the tool needs Tasks

**Decision**: two answers, by protocol era.

- **A 2026-07-28 request without the declaration** (it carries the `Mcp-Method` header) gets
  JSON-RPC `-32021` with `data.requiredCapabilities.extensions["io.modelcontextprotocol/tasks"] = {}`
  and a message naming the fallback: "generate_sales_report runs as an MCP task, and this client
  didn't say it supports Tasks. Use start_sales_report, then get_report_status." HTTP status 400, as
  the SDK gives `-32021`, with the same CORS headers as the guard's other answers.
  - It comes from a small check between the `/mcp` guard and the MCP handler (`src/tasks/gate.ts`),
    as the SDK makes its own per-method capability checks before dispatch. It acts only when
    `Mcp-Method` is `tools/call` and `Mcp-Name` (plain, or in the `=?base64?…?=` form) is
    `generate_sales_report`; it reads a clone of the body (at most 64 KiB; a bigger body goes on to
    the SDK, which applies its own limit). Every other request passes untouched.
  - The SDK compares `Mcp-Name` with the body, so a request can't name another tool in the header to
    get past the check.
- **A 2025 request** (the older sequence some clients still use) has no per-request capabilities
  and no `-32021`. The tool itself answers `isError: true` with the same words. The tool keeps this
  check for every request, so a call that somehow passed the gate still gets no task.

**Rationale**: the extension's rule is a must, and this is the one place a JSON-RPC error can come
from before `McpServer` (R3). The text names the fallback tools, so the model can switch.

**Alternatives**: an `isError` result for every client (simpler, but breaks the must); building the
report inside the call for clients without Tasks (the long work the step exists to avoid, and the
README keeps the step 13 tools as the fallback).

## R5. The task handle and the company check

**Decision**: the handle is the run's Workflow instance ID, `<orgId>-<runId>`, as in step 13.

- `runId` is `crypto.randomUUID()` (122 random bits), so handles can't be guessed or enumerated.
- **Ownership.** A handle counts only if it is exactly `reportInstanceId(callerOrgId, runId)` for a
  UUID `runId` (its last 36 characters), **and** the run is found in the caller's company's records,
  under row-level security, through the step 7 tenant router. The company comes from the verified
  token, never from the handle.
- **One answer for every miss.** Another company's handle, a malformed one and an unknown one all
  get `-32602` "Task not found.", from `tasks/get`, `tasks/update` and `tasks/cancel`, and nothing is
  touched. The handle's company prefix is compared before any query, so another company's handle
  never reaches a database.

**Rationale**: the README asks for the instance ID, checked against the caller's company. Any copy of
the server can answer for a handle, because the run lives in Neon and the instance is found by name.

**Alternatives**: a separate task table (a second record of the same run).

## R6. Who may read, answer and cancel

**Decision**:

| Request | Who | Anyone else in the company |
| --- | --- | --- |
| `tasks/get` | any member or admin | — |
| `tasks/update` | only the person who started it | `-32602` "Only the person who started this report can answer its question." |
| `tasks/cancel` | the person who started it, or an admin | `-32602` "Only the person who started this report, or an admin of the company, can cancel it." |

- The role is the request's, re-checked by the step 7 guard on every request.
- JSON-RPC has no "forbidden" code, and the extension names none; `-32602` (invalid params) says
  that this task ID isn't one the caller may answer or cancel. The words differ from "Task not
  found." because the caller can read the task anyway.
- None of the three counts against the step 11 change limit: each acts once on a task that exists.

**Rationale**: reading matches `get_report_status` (any member sees the company's runs); answering is
the README's rule; cancelling follows the spec's assumption (an admin manages the company's work).

**Alternatives**: the starter only, for all three (an admin couldn't stop a colleague's report).

## R7. A task's status, from the run and its job

**Decision**: the run in Neon is the record; the instance is asked only while the run is in progress.

| Run state | Task status | Shown |
| --- | --- | --- |
| `building` | `working` | `statusMessage`: the run's step, such as "reading orders, page 3 of 10" |
| `awaiting_confirmation`, no answer yet | `input_required` | `inputRequests` (R9); the deadline in `statusMessage` |
| `awaiting_confirmation`, answer recorded | `working` | "taking the answer" |
| `waiting`, `approved`, `published`, `refused`, `expired` | `completed` | `result`: the report (R12) |
| `failed` | `completed` | `result` with `isError: true`: the run's error, which says what to do next |
| `cancelled` | `cancelled` | `statusMessage`: the reason |
| `building` or `awaiting_confirmation`, instance `errored`, `terminated` or gone | `failed` | `error`: `-32603` "The report's job stopped before it finished. Start a new report." |

- `createdAt` is the run's `created_at`; `lastUpdatedAt` its new `updated_at`, set by every write.
- `ttlMs` is `null`: the task reads from Neon for as long as the run exists (a finished instance is
  kept only 3 days, so status never depends on it alone). `pollIntervalMs` is 5000.
- Progress also goes into the run's new `pages_read` and `pages_total`, for the screen's bar.

**Rationale**: the extension keeps `failed` for protocol errors, and a recorded failure is a tool
error. A job that stopped without recording why is like a server fault, so `failed` with `-32603`.

**Alternatives**: `failed` for every failure (breaks the extension's must).

## R8. The period

**Decision**: whole months, given as `YYYY-MM`.

- `generate_sales_report` takes `start_month` and `end_month`, both optional: the start defaults to
  January of the current UTC year, the end to the current UTC month. Allowed: start from 2000-01, end
  no later than the current month, start no later than end, at most 24 months.
- `start_sales_report` keeps its `year` input (2000 to the current year). Its run's period is
  January to December of that year: 12 months, so it never asks, as in step 13.
- The run stores `period_start` and `period_end` (the first day of each month) instead of
  `report_year`; migration 0018 fills them from `report_year` for any existing run.
- The report has one month line per month of the period, in order, across a year boundary.
- **Too many orders.** `start run` counts the period's orders. Over 100,000 (the most one report
  reads), the run fails at once with the step 13 reason, before any question, so nobody confirms a
  report that can't be built. The page loop's step 13 check stays for orders added meanwhile.

**Rationale**: the README's rule is about a report covering more than a year; months make the size
exact. 24 months keeps a report inside the 100,000-order bound for the companies here.

**Alternatives**: any date range (days add nothing to a monthly report); a year list.

## R9. The question for long reports

**Decision**:

- When the period covers more than 12 months, after `start run` has counted the orders, the job moves
  the run to `awaiting_confirmation`, with `asked_at` and `answer_by` (24 hours later).
- `tasks/get` then gives one input request, under the key `confirm-period` (one question per task,
  so the key is never reused):

  ```json
  { "method": "elicitation/create",
    "params": { "mode": "form",
      "message": "Build the sales report for 2025-01 to 2026-06? It covers 18 months and reads 12,345 orders.",
      "requestedSchema": { "type": "object",
        "properties": { "confirm": { "type": "boolean", "title": "Build this report",
          "description": "Yes builds the report. No cancels the task." } },
        "required": ["confirm"] } } }
  ```

- Answers: `{ action: "accept", content: { confirm: true } }` confirms. `accept` with
  `confirm: false`, `decline` and `cancel` decline. Any other shape for `confirm-period` gets
  `-32602` and changes nothing, so the person can answer again. Other keys are ignored.
- **Clients that can't show a form.** A period over 12 months starts only if the starting request
  declared form elicitation (`elicitation.form`, or a bare `elicitation: {}`, which the SDK also reads
  as form). Otherwise the tool answers `isError: true`: "This client can't show the confirmation a
  report over 12 months needs. Choose 12 months or fewer." Nothing is started.

**Rationale**: the README's form "states the size and asks the user to confirm"; one boolean is the
smallest form every client can draw. Refusing up front avoids a task that waits 24 hours for a form
its client can't show.

**Alternatives**: a form with no fields (some clients refuse an empty schema); asking before the task
starts with an `input_required` result (the README asks for `input_required` on the task).

## R10. Taking an answer

**Decision**: the answer is recorded in Neon first; the event only wakes the job.

1. `tasks/update`, from the starter, for a run still `awaiting_confirmation` with no answer, records
   `answer` and `answered_at` with one conditional update (the step 13 claim pattern).
2. It sends the event `report-confirmation` to the run's instance. If the send fails, it undoes the
   record (conditionally) and answers `-32603` "The answer couldn't reach the report's job. Send it
   again.", as `approve_report` undoes its claim.
3. The job, woken, runs `take answer`: it locks the run's row and, under the lock, right before it
   writes, reads from D1 that the starter is still a member (any role). Then:
   - confirmed and still a member: back to `building`;
   - declined: `cancelled`, "the person who started it declined the report";
   - no longer a member: `cancelled`, "the person who started it is no longer a member".
4. **No answer in 24 hours.** The wait times out and `end wait` runs, also under the lock: an answer
   that was recorded but whose event never arrived is taken as in step 3; otherwise the run ends
   `cancelled`, "no answer in time", or "the person who started it is no longer a member" if the
   starter was removed meanwhile.
5. A woken job that finds no answer recorded waits again, for what is left of the window, as step 13's
   approval does.

**Rationale**: the README's re-check "when the answer arrives", done where the answer takes effect.
Recording first makes a second answer change nothing, and an answer is never lost with its event.

**Alternatives**: the answer only in the event's payload (lost with a failed event, and a payload is
never trusted anyway).

## R11. Cancelling

**Decision**: a conditional update, then `terminate()`.

1. The run moves from `building` or `awaiting_confirmation` to `cancelled`, with `cancelled_by`, the
   reason ("cancelled by the person who started it" or "cancelled by an admin"), `ended_at` and
   `updated_at`, in one conditional update. A run in any other state isn't touched, and the answer is
   still the empty acknowledgement.
2. Then the instance is terminated. `terminate()` throws for an instance already errored, terminated
   or complete (Workflows docs, 2026-12-10); that is caught and logged, and the answer doesn't change.
   A terminated instance can't be resumed.
3. Even if the terminate fails, no report is saved: each page step's progress write is conditional on
   `building` and stops the job when it matches no row, and `save report` is conditional on
   `building`, as in step 13.
4. **Races.** The cancel, `save report` and `take answer` each change the run with a conditional
   update on its row, so Postgres takes them one at a time: whichever commits first wins, and the
   others match no row. A task is never both completed and cancelled.

**Rationale**: the README: "cancellation by terminating the Workflow instance". Neon first, so the
record is right even when the platform call fails.

**Alternatives**: terminate first (a failed write would leave a stopped job whose run says building).

## R12. The task's result

**Decision**: once the report is saved, the result is a `CallToolResult`:

- text: "Sales report for 2025-07 to 2026-06 (12 months): <the step 13 summary sentence>. An admin's
  approval publishes it (approve_report).";
- `structuredContent`: `run_id`, `task_id`, `period` (`start`, `end`, `months`), `currency` and
  `summary` (totals, each month, the top 5 products and customers), as `get_report_status` gives it.

It is built only from the saved report and the run's fixed fields, so it doesn't change when the run
is published, refused or expired; `get_report_status` shows that. A failed run's result is
`isError: true` with the run's error.

**Rationale**: FR-011, and the extension: "`tasks/get` returns exactly what the underlying request
would have returned".

## R13. The TaskStatus screen

**Decision**: a fourth MCP Apps screen, `task-status`, built like step 09's, linked from both
`generate_sales_report` and `get_report_status`.

- With a summary in the tool result, it shows the report: totals, months, top products and
  customers. With a run still in progress, it shows the state, the step and a bar from `pages_read`
  of `pages_total`, and asks `get_report_status` for that run every 3 seconds (through the MCP Apps
  bridge, as step 09's screens call tools) until the report is saved or the run ends.
- A host that draws the screen when the task starts gets the handle, not a result. The handle ends
  with the run's ID, so the screen reads the run ID from it and follows `get_report_status`.
- A cancelled or failed run shows its reason or error. The screen follows the host's theme and stays
  small, as step 09's do.

**Rationale**: whether a host draws a screen for a task's result isn't settled, so the screen also
works from the fallback status tool; `get_report_status` is a normal tool every client can call.

**Alternatives**: calling `tasks/get` from the screen (the MCP Apps bridge proxies tool calls, not
extension methods).

## R14. Testing tasks in the Workers runtime

**Decision**:

- `test/helpers/tasks-client.ts` sends hand-built 2026-07-28 requests to the Worker's own fetch: the
  headers (`MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`, `Authorization`, `Host`, `Accept`) and
  the `_meta` envelope, with its keys from the SDK's exported constants, declaring the tasks
  extension and form elicitation unless a test says not to. It reads a JSON or an event-stream answer.
  A test checks that its `tools/list` gives the same tools as the SDK client's, so the envelope is
  right.
- The step 13 SDK client stays for the fallback tools, and for `server/discover`.
- The Workflow runs in the local runtime: `introspectWorkflowInstance` with `mockEvent`,
  `forceEventTimeout` and `waitForStatus("terminated")` (the local binding has `terminate`).
- One test file at a time, never two runs at once, with free memory checked first.

**Rationale**: the SDK client can't receive a task handle (R3); a raw helper shows the wire exactly.

**Alternatives**: the ext-tasks client session (a new package and a raw dispatcher to write anyway).

## R15. The copy and the resources

**Decision**: as step 13 did, one step up:

- Worker `learn-mcp-step-14`, D1 `learn-mcp-step-14-auth`, its own KV namespace, two Hyperdrive
  configurations (shared and Saffron's) with query caching off, queues
  `learn-mcp-step-14-order-imports` and its `-dlq`, Workflow `learn-mcp-step-14-sales-report`
  (binding `SALES_REPORT`, class `SalesReportWorkflow`), its own Durable Object namespace and test
  cluster, the test port one above step 13's.
- Neon branch `step-14` from `step-13`. Neon is at its branch limit, so the learner makes room first;
  only the learner deletes a branch.
- `compatibility_date` is the day of the copy, in UTC.

**Rationale**: AGENTS.md "Copying a step": nothing shared with step 13, which stays live for grading.
