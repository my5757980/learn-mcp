# Observability: where to look when something breaks

Stockroom Inventory leaves three kinds of evidence: log lines, traces and the audit table. This page says what each
one holds, where to find it, and which to open first for the failures we have seen or expect. Nothing in any of them
names a person, holds a note, a row of a list or a tool's arguments, or carries a secret: they can be shared with a
client's support team as they are.

## What the server writes

### 1. One `tool.audit` line per tool call

Written by `src/security/audit.ts` for every call, read or change, beside the call's row in the audit table:

| Field | What it holds |
| --- | --- |
| `org` | the company's ID |
| `request` | the request ID: new for every `/mcp` request, and the same in the trace (`request.id`) and in the audit table (`request_id`) |
| `event` | always `tool.audit` |
| `user` | the person's user ID, never their email or name |
| `tool` | the tool's name |
| `outcome` | `ok`, `error` (the tool refused, in words the person sees), `input_required` (waiting for a confirmation), `rate_limited`, `insufficient_scope` or `failed` (something broke) |
| `ms` | how long the call took |
| `errorType` | only when the call didn't succeed: `tool_error`, `rate_limited` or `insufficient_scope`, or for a thrown error its class name (for example `DatabaseUnavailableError`), never its message |

### 2. The other log lines

Each one names what happened in `event`, with the company in `org` and the request in `request` first. A failure the
person sees also has a `ref`, which is in the message they get ("… (ref 1b9e…)"), so a support question leads
straight to the line.

| Area | Events |
| --- | --- |
| Database | `db_error`: `kind` is `connect`, `timeout` or `dropped`, `code` the SQLSTATE, `message` the driver's message with secrets masked and cut to 300 characters, and `outcome: "unknown"` when the connection broke after COMMIT was sent, so the person is told to look before trying again |
| Tools | `tool_error` (an error no tool expected, with its class and code), `confirmation.refused` (with `tool` and `reason`: `expired`, `bind` for another call, person or company, `mac` when it was copied wrong or changed, `malformed` or `missing`), `confirmation.not_configured` (the environment has no `CONFIRM_STATE_KEY`), `limits.unreachable` (a rate limiter didn't answer, so the call was refused), `audit.write_failed` (the row couldn't be written; the call still went through and this line is the record) |
| Company and people | `company.rename_failed` (the new name couldn't be saved in D1), `names.lookup_failed` (the names of people or of the company couldn't be read from D1; IDs are shown instead), `playbook.failed` (a company's playbook skill couldn't be read) |
| Dashboard | `dashboard.shown`: the parts the model chose, in its order, and `days`. Never the figures. ChatGPT doesn't show a call's arguments, so this line is how the evaluation sees its choice there |
| Imports (the queue) | `import.send_failed` (the queue didn't take the pieces, and nothing was saved); per piece, with `import`, `first`, `last` (its rows) and `attempt`: `import.piece.done` (`done`, `failed`, `ms`), `import.piece.repeated` (delivered again, nothing left to do), `import.stopped` (the importer is no longer a manager, `failed` rows marked), `import.piece.failed` (with `error`, `code` and `again_in` seconds), `import.piece.gave_up` (from the dead-letter queue, after four tries), `import.piece.unknown` (a dead piece of an import that was never saved) and `import.piece.invalid` (a message that isn't a piece, thrown away) |

### 3. Traces

`observability` and `observability.traces` are on in `cloudflare.config.ts`, in every environment, with no sampling,
so every request is traced. Cloudflare's own spans cover the handler, D1 and fetch calls.
`src/observability/spans.ts` adds two of our own:

| Span | Where | Attributes |
| --- | --- | --- |
| `neon.transaction` | every database transaction, in `withTenant` (`src/tenancy/db.ts`) | `tenant.org`, `db.mode` (read or write), `request.id` |
| `queue.send` | the send of an import's pieces (`src/imports/queue.ts`) | `tenant.org`, `request.id`, `import.number`, `messages` (how many pieces) |

A span that fails is marked `error`, with `error.type` set to the error's class name, never its message.

### 4. The audit table

`public.audit_log` in Neon has one row per call: `org_id`, `entry_id`, `at`, `user_id`, `tool`, `outcome`,
`request_id` and `duration_ms`. It is under the company's row-level security like every business table, and the
server's own database role can only add rows and read them, never change or delete them. Read it across companies
only with the owner's connection, never through the server.

## Where to find them

- **Live:** `npx cf observability tail --worker learn-mcp-step-21` (or `learn-mcp-step-21-staging`) prints each
  request's lines as they happen. Good for watching a test call; it keeps nothing.
- **Workers Logs:** in the Cloudflare dashboard, **Workers & Pages**, the Worker, then **Observability**. The query
  builder filters the JSON fields directly:
  - `event` = `tool.audit` and `outcome` = `failed` lists every call that broke;
  - group by `errorType` or by `tool` to see what fails most;
  - `request` = an ID shows every line of that one request, and `ref` = a reference the one line a person saw.
- **From the command line:** `npx cf telemetry query` runs the same queries (`--body` with a JSON query), which is
  how a check is proved after a live test.
- **Traces:** on the same Observability page. Each request is one trace: the spans in order, their times, which one
  failed, and the attributes above.
- **Queues:** the dashboard's **Queues** page shows each queue's backlog and its consumer's errors, for
  `learn-mcp-step-21-imports` and `learn-mcp-step-21-imports-dlq` (and the staging pair).
- **The audit table:** as the owner,
  `SELECT tool, outcome, count(*) FROM public.audit_log WHERE at > now() - interval '1 day' GROUP BY 1, 2;`

## Common failures, and what to open first

| Symptom | Open first | Then |
| --- | --- | --- |
| A tool says the database isn't answering (with a ref) | Logs: `event` = `db_error` and `ref` = the ref | `kind` says connect, timeout or dropped. The trace's `neon.transaction` span shows how long it waited. Check the Neon branch's compute and the Hyperdrive configuration |
| A tool says a change may or may not have been saved | Logs: `db_error` with `outcome` = `unknown` | Look at the order or the product before trying again: the change may be there |
| "Not allowed" for someone who should be allowed | Logs: `event` = `tool.audit` and `user` = their ID | `insufficient_scope`: the app wasn't given the scope when they connected, so they reconnect and allow it. `error` on a manager's tool: their role in D1 is staff |
| "Too many calls" | `errorType` = `rate_limited` | The limits are per person, in their company: 120 calls and 30 changes a minute. `limits.unreachable` means the limiter didn't answer, so the call was refused |
| A confirmation doesn't work | `event` = `confirmation.refused` and the person's `request` | `reason` says why: `expired` after five minutes, `bind` when it was made for other arguments, another person or another company, `mac` when it was copied wrong or changed. One used once already is refused by the tool, in words. `confirmation.not_configured` means the environment lacks `CONFIRM_STATE_KEY` |
| An import stays "still being worked through" | `get_import_status`, then the import's `import.piece.*` lines (`import` = its number) | `import.piece.failed` lines with `again_in` are retries; the queue's backlog in the dashboard; `import.piece.gave_up` lines and the failed rows' reason. After an hour the status says the waiting rows were given up |
| An import stopped half way | `event` = `import.stopped` | The person who started it lost the manager's role or left the company; the rows before it stay done |
| An import never started | `event` = `import.send_failed` | The queue didn't take the pieces, and nothing was saved; the same confirmation works when the queue is back |
| A screen is empty, or the model picked odd parts of the dashboard | `event` = `dashboard.shown` | The parts and the days the model chose |
| A client can't finish connecting | The trace of `POST /api/auth/oauth2/token` or `/oauth2/register` | A 429 on `/oauth2/register`: five app registrations a minute from one address. D1 spans show how long each step took |
| An error page, or an app that says the server answered 503 | The Worker's metrics: requests with the outcome "Exceeded CPU Time Limits" (`exceededCpu` in the logs) | Cloudflare's free plan [allows 10 ms of CPU a request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) and lets a Worker go over it only now and then. A request here takes 12 to 108 ms (24 December), so a busy hour gets some of them stopped. Waiting helps; the fix is the Workers Paid plan |
| A call is slow | The trace | Which span took the time: `neon.transaction`, a D1 call or the queue send |

## What never goes in a log line or a span

No email, no name, no note, no row of a list, no token, no secret and no argument value. The person is their user
ID, the company its org ID, and an error its class name, a fixed category or a reference. The tests check it:

- `test/security/audit.test.ts`: the audit line says who, which tool, how it ended and what kind of failure it was,
  and holds no name, email, token or note; a thrown error is named by its class, never its message.
- `test/security/secrets.test.ts`: the log holds no password, email or token of a whole connection, even when
  something goes wrong, and no line about a confirmation holds the key or a token.
- `test/spans.test.ts`: spans are written for each transaction of a tool call, with the company, the mode and the
  request, and no data; a failed span names the error's class, never its message.
- `test/imports/consumer.test.ts`: an import's lines have the company, the request and the counts, and never what a
  row says.
