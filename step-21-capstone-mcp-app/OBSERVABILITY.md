# Observability: where to look when something breaks

The server leaves three kinds of evidence (step 17): log lines, traces and the audit table. This page
says what each one holds, where to find it, and which to open first for the failures we have seen or
expect.

## What the server writes

### 1. One `tool.audit` line per tool call

Written by `src/security/audit.ts` for every call, before the call's audit row:

| Field | What it holds |
| --- | --- |
| `org` | the company's ID |
| `request` | the request ID. It is new for every `/mcp` request, and the same ID is in the trace's spans (`request.id`) and in the audit table (`request_id`) |
| `event` | always `tool.audit` |
| `user` | the person's user ID, never their email or name |
| `tool` | the tool's name |
| `outcome` | `ok`, `error`, `input_required`, `rate_limited`, `limit_reached` (step 20), `insufficient_scope` or `failed` |
| `ms` | how long the call took |
| `credits` | what the call cost the company's month in the end (step 20, [BILLING.md](BILLING.md)): 0 for a free tool, and for a call whose credits were given back |
| `errorType` | only when the call didn't succeed: `tool_error`, `rate_limited`, `limit_reached` or `insufficient_scope`, or for a thrown error its class name (for example `DatabaseUnavailableError`), never its message |

### 2. The other log lines

Each one names what happened in `event`. A failure also has a `ref`, which the person sees in the
error message, so a support question ("it said ref 1234…") leads straight to the line.

| Area | Events |
| --- | --- |
| Database | `db_error` (`kind` is connect, timeout or dropped, `code` is the SQLSTATE, and `message` is the driver's message with secrets masked), `tenant_setup_error`, `tier_error` |
| Tools | `tool_error` (an unexpected error, with its class name), `user_state_error`, `confirmation.refused`, `call_limit_unreachable`, `audit.write_failed` |
| Imports (the queue) | `import.send_failed`, `import.dead.gave_up`, `import.dead.import_failed`, `import.dead.invalid` |
| Reports (the Workflow) | `report.start_failed`, `report.step.error`, `report.step.done`, `report.terminate_failed` |
| Events | `event.published`, `event.publish_failed`, `event.delivered`, `event.delivery_failed`, `event.budget_exhausted`, `outbox.relay`, `outbox.relay_failed` |
| Dashboard (step 19) | `dashboard.shown`: the screen's design, never its data. `parts` in the order the model chose them, `period` (its months), `preset` (or null for months the model gave), and `monthsAhead` when there is a forecast. ChatGPT doesn't show a call's arguments, so this is how the manual pass sees what each client chose |
| Usage (step 20) | `usage.unreachable` (the plan or the counter couldn't be read, so the call was refused), `usage.not_given_back` (a failed call kept its credits), `usage.no_cost` (a tool without a price: our mistake) |
| Payments (step 20) | `checkout.started` (the person's ID and the plan), `checkout.failed` with `error`, which is Stripe's kind of error (such as `StripeAuthenticationError` for a wrong key) or `StripeSetupError`, `plans_page.failed`, `stripe.webhook` with its `outcome` (below), `stripe.second_subscription` |

A `stripe.webhook` line has the event's ID and type, the company once it is known, and one of these
outcomes: `applied` (with the new `plan` and `status`), `repeat`, `older`, `ignored` (with `why`),
`unused`, `unknown` (not one of our sessions), `too_early` (Stripe is asked to send it again),
`not_signed`, `live`, `too_large`, `not_set_up` or `failed`. Never the body, a name, an email or an
amount.

### 3. Traces

`observability.traces` is on in `cloudflare.config.ts`, in every mode, with no sampling rate, so every request is traced.
Cloudflare's own spans cover the handler, fetch calls, D1, KV, Durable Objects and queue sends.
`src/observability/spans.ts` adds five spans of our own:

| Span | Where | Attributes |
| --- | --- | --- |
| `neon.transaction` | every database transaction (`src/tenancy/router.ts`) | `tenant.org`, `tenant.tier` (shared, dedicated or unknown), `db.mode` (read or write), `request.id` |
| `neon.lookup` | the webhook's one narrow question, whose Checkout session is this (step 20) | `tenant.tier`, `db.mode`, `request.id`; no company, because it isn't known yet |
| `queue.send` | each send to the imports or the events queue | `queue`, `messages` (how many), `request.id` |
| `workflow.create` | starting a sales report | `workflow`, `request.id` |
| `workflow.status` | reading a report's status | `workflow`, and `tenant.org` or `workflow.instance` |

A span that fails is marked `error`, with `error.type` set to the error's class name.

### 4. The audit table

`public.audit_log` in Neon has one row per call: `id`, `org_id`, `at`, `user_id`, `tool`, `outcome`,
`request_id`, `duration_ms` and, from step 20, `credits`. The server's own database role can only add
rows, never change or delete them (step 16). Read it with the owner's connection, never through the
server.

## Where to find them

- **Live:** `npx cf observability tail --worker learn-mcp-step-21`
  prints each request's lines as they happen. It's good for watching a test call, but it keeps nothing.
- **Workers Logs:** in the Cloudflare dashboard, **Workers & Pages**, then **Observability**. The Query
  Builder filters the JSON fields directly:
  - `event` = `tool.audit` and `outcome` = `failed` lists every call that failed;
  - group by `errorType` or by `tool` to see what fails most;
  - `request` = an ID, then the **Invocations** tab, shows every line of that one request.
- **Traces:** on the same Observability page. Each request is one trace. Open it to see the spans in
  order with their times, which one failed, and the attributes of the custom spans.
- **Metrics:** the Worker's own metrics (requests, errors, CPU time and wall time). The dashboard also
  shows the queues (backlog and consumer errors), the Workflow's instances (running or errored) and
  Hyperdrive.
- **The audit table:** as the owner,
  `SELECT tool, outcome, count(*) FROM public.audit_log WHERE at > now() - interval '1 day' GROUP BY 1, 2;`

## Common failures, and what to open first

| Symptom | Open first | Then |
| --- | --- | --- |
| A tool says the database isn't answering (with a ref) | Logs: `event` = `db_error` and `ref` = the ref | `kind` says connect, timeout or dropped. The trace's `neon.transaction` span shows how long it waited. Check the Neon branch's compute and Hyperdrive's metrics |
| A tool says the monthly usage couldn't be checked (with a ref) | Logs: every line with `ref` = the ref | `usage.unreachable` with a `db_error` beside it: the shared database, as in the row above. Every company's plan is in it, so dedicated companies are refused too. `usage.unreachable` alone: the company's counter didn't answer |
| One company's calls fail while the others work | Logs: `org` = the company, `outcome` isn't `ok` | `tenant_setup_error` means a dedicated company's binding is missing from the router; `tier_error` means its tier couldn't be read |
| "Not allowed" for someone who should be allowed | Logs: `event` = `tool.audit` and `user` = their ID | `insufficient_scope` means the token lacks the scope, so they reconnect and grant it. An `error` outcome on an admin tool usually means their role isn't admin: check it with `list_company_members` |
| "Too many calls" | `errorType` = `rate_limited` | The call limit (step 16) is per person. `call_limit_unreachable` means the limiter didn't answer, so the call was refused |
| "Monthly limit reached" when it shouldn't be | `get_my_plan` as that company, then the audit log's `credits` by tool for the month (BILLING.md, "Watching it") | `usage.not_given_back` lines, and whether the plan changed this month |
| A company paid and its plan didn't change | Logs: `event` = `stripe.webhook` around that time | No line: Stripe's dashboard shows whether it sent the event, and to which address. `not_signed`: the Worker has another endpoint's secret. Run the setup again (BILLING.md): it also sends the events that were lost meanwhile. `too_early` or `failed`: Stripe sends it again by itself, for a few hours. If it gave up, `checkout.paid_unconfirmed` names the company, and the setup puts that right too |
| A bulk import never finishes | The import's `import.*` lines and the trace's `queue.send` span | The queue's backlog, and the dead-letter queue's lines (`import.dead.*`) |
| A report stays at "building" | `report.step.error` lines and the trace's `workflow.create` span | The Workflow's instance in the dashboard (errored or terminated), and what `get_report_status` says |
| A webhook isn't delivered | `event.delivery_failed` (with `reason`, and `final` once it gave up) | `event.budget_exhausted`, the events dead-letter queue, and the hourly `outbox.relay` line (the cron at minute 7) |
| A client can't finish connecting | The trace of `POST /api/auth/oauth2/token` | `canceled` near 10 seconds: the client gave up waiting. Its D1 spans show how long each call took and from which region (RELEASE.md, "Where it runs") |
| A call is slow | The trace | Which span took the time: `neon.transaction`, a D1 or KV call, or a fetch |

## What never goes in a log line or a span

No email, no name, no token, no secret and no argument value. The person is their user ID, the company
its org ID, and an error its class name or a reference. `test/observability/observability.test.ts`
checks every console line of a member's calls, including a failed one, for the email argument, a
customer's name and the person's token.

The `db_error` line keeps the driver's message, masked with `maskSecrets` and cut to 300 characters.
Postgres puts row values in an error's `detail`, which is never logged, and every tool checks its input
with Zod before any query runs, so an argument value doesn't reach that message.
