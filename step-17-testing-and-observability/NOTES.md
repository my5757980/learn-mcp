# Step 17: Testing, Evals and Observability

**Live MCP server:** https://learn-mcp-step-17.yaseen-fde3.workers.dev/mcp

## What was built

Step 17 is a copy of step 16 with its own Worker (`learn-mcp-step-17`), D1 sign-in database, KV
namespace, four queues, Workflow, call-limit namespace, Neon branch `step-17` and two Hyperdrive
configurations (query caching off). On top of step 16 it adds:

- an `errorType` in every `tool.audit` log line: a fixed category or a thrown error's class name, never
  its message (`src/security/audit.ts`);
- traces, with four custom spans: `neon.transaction`, `queue.send`, `workflow.create` and
  `workflow.status` (`src/observability/spans.ts`), carrying IDs and counts only;
- [OBSERVABILITY.md](./OBSERVABILITY.md): what the server writes and where to look when something breaks;
- a test that no log line holds an email, a name, a token or an argument value, and tests of the spans
  (`test/observability/observability.test.ts`).

## Test plan

### What each kind of check catches that the others don't

| Check | How it runs here | What only it catches | What it can't catch |
| --- | --- | --- | --- |
| **Unit tests** | Vitest on one function: the CSV parser, cursors, the HMAC seals, scopes, money, report totals, `errorTypeOf`; the widgets' logic in Node | wrong logic in one function, with exact inputs, in milliseconds | whether the parts fit together over MCP |
| **Integration tests over MCP** | a real MCP client sends JSON-RPC to the Worker in the Workers runtime, with a signed token, a local Postgres under row-level security, and D1, KV, Durable Objects, queues and the Workflow run locally | the whole path of one call: the token, the tenant context, the schemas, the database rules, the answer's shape and the audit row | which tool a model picks, and anything only production has (real Hyperdrive, real OAuth clients) |
| **Isolation tests** | the cross-tenant suite (`test/tenancy/`), the data matrix, and each area's authority tests | one company reading or changing another's data, and a removed or demoted person still acting through a queue, Workflow, task or event | a model's choices |
| **Evals** | 30 prompts from a sales manager and staff, through the Claude API (choice only, plus a connector run) and one by one in claude.ai and ChatGPT | a model picking the wrong tool or arguments because of a name, a description or a schema, and tools that overlap | bugs inside a tool (the choice-only part never runs one) |
| **Logs and traces** | Workers Logs, `wrangler tail`, traces with the custom spans, the audit table | what really happened in production: which call failed, for which person and company (by ID), and where the time went | nothing in advance: they explain a failure, they don't prevent one |

### What covers each part of the server

| Part | Unit | Integration over MCP | Isolation | Evals | Logs and traces |
| --- | --- | --- | --- | --- | --- |
| Read tools: `list_orders`, `get_sales_summary`, `describe_schema`, `list_my_companies`, `list_company_members`, `get_company_settings`, `list_recent_events` | `page-marker` | `list-orders`, `sales-summary`, `currency`, `describe-schema`, `members`, `company-settings`, `list-recent-events`, `contract`, `strict-inputs` | `tenancy/cross-tenant`, `sales-isolation`, `data-matrix`, `query-check` (a query that forgot its company filter) | the right tool and filters for "my newest orders", "sales by month" and the like | `tool.audit`, `neon.transaction` (read) |
| Search: `find_products`, `search_sales_policy`, `answer_business_question` | `split`, `score`, `search-boundary`, `test-embedder` | `find-products`, `search-sales-policy`, `questions`, `store`, `retrieval-eval` (the question set) | `tenancy/cross-tenant`, `data-matrix` | search by meaning picked over exact lookups | `tool.audit`, `neon.transaction` |
| Write tools: `create_order`, `update_company_settings`, `update_company_playbook`, `add_policy_document`, `invite_member`, `remove_member` | `security/confirm` (the seal) | `create-order`, `company-settings`, `update-company-playbook`, `add-policy-document`, `members`, `write-limit-tools`, `security/hardening` | `data-matrix`, `roles`, `row-level-security` | a write chosen only when asked (staff see the admin tools too, and the server refuses them by role) | `tool.audit` with `input_required`, then `ok`; `neon.transaction` (write) |
| Drafts in a Durable Object: `add_to_draft`, `view_draft`, `clear_draft`, `submit_draft`, `open_order_form` | `state/limit` | `draft-tools`, `open-order-form`, `state/draft`, `state/user-state` | object names from the verified company and person only (`state/user-state`) | the draft tools picked for "add 3 of P-1 to my order" | Durable Object spans, `user_state_error` |
| Widgets: orders table, sales chart, order form, task status | Node: `widgets/*` (paging, bars, contrast, payload budget, untrusted text) | `widget-resources`, `screen-arguments`, `capabilities` | each widget's data comes from its own company's tool call | the widget expected for each prompt (manual pass) | the tool call behind the widget |
| Skills: the shared skill and each company's playbook | `build/skills-build` | `skills/shared-skill`, `skills/company-playbook` | a playbook served only to its company (`cacheScope: "private"`) | — | `playbook_error` |
| Queue consumers: imports and events | `imports/csv`, `imports/rows`, `imports/message` | `bulk-import-orders`, `get-import-status`, `imports/consumer`, `imports/retry`, `imports/dead-letter`, `events/delivery` | `imports/authority`, `events/authority` (removal mid-run) | `bulk_import_orders` only when asked | `queue.send`, `import.*`, `event.*` |
| Workflow: the sales report | `reports/period`, `reports/totals`, `reports/params` | `start-sales-report`, `get-report-status`, `approve-report`, `reports/workflow` | `reports/authority`, `reports/authority-reasons` | the report tools for "build my 2026 report" | `workflow.create`, `workflow.status`, `report.*` |
| Tasks: `generate_sales_report` | `tasks/declared` | `tasks/lifecycle`, `tasks/cancel`, `tasks/answer`, `tasks/view`, `tasks/handle`, `tasks/gate` | `tasks/authority` | — | `workflow.create`, the task's status reads |
| Events: subscriptions, polling and webhooks | `events/cursor`, `events/sign`, `events/webhook-url`, `events/subscription` | `events/subscribe`, `events/poll`, `events/raise`, `events/relay`, `events/extension` | `events/authority` | — | `event.*`, `outbox.relay`, `queue.send` |
| Sign-in and authority | `security/scopes`, `password` | `auth-flow`, `auth-unauthorized`, `choose-company`, `invitation-page`, `client-document-fetch` | `tenant-context`, `roles` (a removed person refused on the next call) | — | `tool.audit` with `insufficient_scope` |
| Tenancy and the database | `tenant` | `tier`, `router`, `tenancy/routing`, `hyperdrive-binding`, `connector-role`, `migrations` | `tenancy/cross-tenant`, `row-level-security`, `sales-isolation` | — | `neon.transaction` with `tenant.tier`, `tenant_setup_error` |
| Logs and spans | `observability/observability` (`errorTypeOf`, a failed span) | `observability/observability` (a member's calls and their spans) | no other company's or person's data in a line | — | this is what they test |

The test files are named without `test/` and `.test.ts`. 121 Workers files (the two in `test/evals/`
check the eval set and its scorer) and 16 Node files. (Since 20 December 2026 there are 17: the oracle's
cases and match rule have tests in `test/build/oracle-cases.test.ts`.)

## Architecture check

The rules are in [ARCHITECTURE.md](./ARCHITECTURE.md): all seven that were proposed from the code,
chosen by the learner on 2026-12-12. `scripts/check-architecture.sh` (`npm run check:architecture`)
runs in CI before the typecheck and the tests.

The deliberate failure: `import pg from "pg";` added as line 4 of `src/tools/list-orders.ts`.

```text
$ npm run check:architecture
R1 database-driver: src/tools/list-orders.ts:4:import pg from "pg";
check-architecture: 1 place(s) cross a rule in ARCHITECTURE.md.
exit 1
```

Then the import was undone (the file is the same as step 16's again), and the check passed:
`check-architecture: all 7 rules hold.` Two more checks of the check itself: a throwaway file that
crossed each rule once was caught nine times (one line for each rule, three for R2) while its comment
line was skipped, and a copy of the script with no `src/tools` folder stopped with exit 2.

## Evals

The eval set is [evals/tool-choice.json](./evals/tool-choice.json): 30 prompts, 15 from the sales
manager (an admin) and 15 from staff (members), each with the tool a good client calls first, the
arguments the prompt states, the widget and whether the tool only reads. Together they reach all 28
tools. `test/evals/eval-set.test.ts` checks every entry against the server's own tools/list, and
`test/evals/tool-choice-score.test.ts` tests the scorer (`evals/tool-choice-score.ts`).

**Why the automated run didn't run.** `scripts/evals.ts` (`npm run evals`) is written for the Claude
API: choice only for all 30 prompts, then the connector run for a few read-only ones. The learner has
no Claude API credits (a Claude Console account, billed apart from claude.ai), so, as the step allows,
a complete manual pass in claude.ai and ChatGPT replaces it. Without a key the script stops and says
why; `npm run evals -- --dry-run` checks the server side for free:

```text
$ npm run evals
No ANTHROPIC_API_KEY in .dev.vars. The automated evals need Claude API credits (...)
exit 1
$ npm run evals -- --dry-run
tools/list: 28 tools for the manager, 28 for staff; all 30 prompts' tools are listed.
Dry run: Claude wasn't called.
```

### The manual pass

All 30 prompts were asked in claude.ai (Haiku 5.5, effort Medium) and in ChatGPT (Free plan, the plugin
"Stockroom step 17"), each in a new chat, as the shared company's admin for the manager prompts and as
its member for the staff prompts (and for the re-runs after the review). The Worker's log
(`wrangler tail`) proves each call. Every call, its arguments and a note on each failure are in
[evals/manual-pass.md](./evals/manual-pass.md), and the raw records are in
[evals/manual-pass.json](./evals/manual-pass.json), both scored by `evals/tool-choice-score.ts`.

**Who typed them.** Claude Code typed every prompt and answered every approval, through Playwright, in
the browser where the learner is signed in to both apps. The learner signed in and chose the account,
and didn't type the prompts. (Added on 17 December 2026: the table at the top used to say "by hand".)

| Client | First pass | Final |
| --- | --- | --- |
| claude.ai (Haiku 5.5) | 23/30 (manager 9/15, staff 14/15) | 28/30 (manager 13/15, staff 15/15) |
| ChatGPT (Free plan) | 24/30 (manager 11/15, staff 13/15) | 29/30 (manager 14/15, staff 15/15) |

Two still fail. M14 fails in both clients: `generate_sales_report` runs only as an MCP Task, neither
client declares the Tasks extension, and the server answers HTTP 400 (`needs_tasks`). M03 fails in
claude.ai: asked "which customers keep coming back?", Haiku charts sales by customer instead of calling
`answer_business_question`.

### The tool-set review

The results were used to review the whole tool set, not one tool at a time. The learner asked Claude to
choose the recommended option for each (the reasons are in
[evals/manual-pass.md](./evals/manual-pass.md#the-tool-set-review)):

1. `get_sales_summary` and `answer_business_question` overlap. Each description now points at the other.
   M03 still fails in claude.ai. The next change to weigh is retiring the three fixed questions that
   the chart already answers.
2. `describe_schema` drew questions meant for `compare_designs`. Its description now points at
   `compare_designs`, and `compare_designs` names "where or why the old spreadsheet and the new database
   give different numbers". M05 then passed in claude.ai.
3. `start_sales_report` (a Workflow) and `generate_sales_report` (a Task) make the same report. Both
   stay. The next change to weigh is listing the task-only tool only to clients that declare Tasks.
4. The three ways to make an order and the two status tools were never mixed up. They stay.
5. "What's new?" went to `list_recent_events` in both clients. It stays.

The four descriptions changed in version `37873a4c`, and `test/contract.test.ts` was updated to match.
After both clients re-read the tool list, M02, M03, M05 and S12 were asked again in each. None got
worse.

## Tests and CI

`npm test` runs 121 test files in the Workers runtime, the cross-tenant suite in `test/tenancy/`
included, then 16 in Node. The workflow
[.github/workflows/step-17-tests.yml](../.github/workflows/step-17-tests.yml) runs the architecture
check, the typecheck and `npm test` on every push that changes the step. The first run, on the two
step 17 commits, passed in 4 minutes 19 seconds:
https://github.com/my5757980/learn-mcp/actions/runs/49002623869 ([ci.png](./ci.png)). Its one
annotation is GitHub's notice that `actions/checkout@v4` and `actions/setup-node@v4` target Node.js 20.

## Logs and traces, live

`wrangler tail` followed every call of the manual pass. Here are three lines from it, with the IDs
shortened:

```text
{"org":"890842ee-…","request":"b3e8276b-…","event":"tool.audit","user":"b18ygr…","tool":"get_sales_summary","outcome":"ok","ms":3078}
{"org":"890842ee-…","request":"c69f0d26-…","event":"confirmation.refused","tool":"invite_member","reason":"mac"}
{"org":"890842ee-…","request":"c69f0d26-…","event":"tool.audit","user":"gR5Osn…","tool":"invite_member","outcome":"error","ms":253,"errorType":"tool_error"}
```

The first line is ChatGPT's chart call for M02, by the member. The other two come from M07: ChatGPT
sent the sealed confirmation back altered, and the server refused it and changed nothing. No line holds
an email, a name or an argument.

The live logs also showed a gap. In ChatGPT, the first call of a write that needs confirmation is logged
as `outcome: "error"` with `errorType: "tool_error"`, because the plain two-call fallback answers with an
error result ("Not done yet: …"). In claude.ai the same first call is logged as `input_required`. So a
count of errors also counts ChatGPT's confirmations. A separate outcome would fix it, but it needs a
migration, because `audit_log.outcome` has a CHECK on its values. That is left for a later step.

In the Cloudflare dashboard (Workers & Pages, `learn-mcp-step-17`), on 12 December 2026:

- **Logs** ([logs.png](./logs.png)): under Observability, Events, a search for `tool.audit`, with
  `tool`, `outcome`, `ms` and `errorType` added as columns. It shows the last hour's 15 tool calls from
  both clients, all `ok`.
- **A trace** ([trace.png](./trace.png) and [trace-log.png](./trace-log.png)): ChatGPT's
  `compare_designs` call for M05, by the member, on version `37873a4c`. It took 3.2 seconds. First come
  the sign-in checks in D1, the KV reads and the call limit. Then come three `neon.transaction` spans
  (2.17 s, 965 ms and 983 ms), and each is almost all its `connect` span. The trace's log is that
  call's `tool.audit` line (`compare_designs`, `ok`, 2,172 ms).
- **Metrics** ([metrics.png](./metrics.png)): the last 24 hours. There were 586 invocations across
  the three versions (`e5661f97`, `4427b51e` and `37873a4c`) and 0 errors. CPU time was 28 ms and wall
  time 1.2 s. The only outbound hosts were chatgpt.com and claude.ai, because the server fetches each
  client's OAuth client document. The dashboard counts only failed invocations as errors. A tool's
  error result is a successful HTTP answer, so it shows only in the logs (`outcome`, `errorType`).

## Verification at four levels (added on 24 December 2026)

The bootcamp added this check after the step was tagged. [VERIFICATION.md](./VERIFICATION.md) has the four
levels with their evidence, what failed, and what it doesn't prove. In short:

- **The answers are right.** The learner worked out ten business answers in a spreadsheet from the seed rows,
  with a lot of help from Claude Code ([oracle.md](./verification/oracle.md) says how much), before anyone asked
  the server. `npm run oracle` compares them with the tools' results: 10 of 10 match, and a wrong answer put in
  on purpose is caught.
- **The screens are right.** Claude Code asked the questions in claude.ai through Playwright, as the three made-up
  people whom the learner had signed in. All nine screens show the oracle's figures
  ([results.md](./verification/browser/results.md)).
- **What it found.** "The whole year" meant different months to Claude and to the spreadsheet. No test had shown
  that, because the tests send exact months. Two questions now name their months.

## Screenshots

- [claude.png](./claude.png): claude.ai (Haiku 5.5) answering M05 with `compare_designs`
  (`revenue_by_city`), after the description change.
- [chatgpt.png](./chatgpt.png): ChatGPT answering M02 with `get_sales_summary` and the sales chart
  widget.
- [ci.png](./ci.png): the passing CI run.
- [evals.png](./evals.png): the eval results, from `evals/manual-pass.md`.
- [logs.png](./logs.png), [trace.png](./trace.png), [trace-log.png](./trace-log.png) and
  [metrics.png](./metrics.png): the logs, a trace of ChatGPT's `compare_designs` call, and the metrics,
  all in the Cloudflare dashboard.

## Reflection

The learner chose these lines on 2026-12-12, and Claude wrote them out.

- What I learned: a tool description is a prompt, and changing two descriptions fixed one eval but
  not another.
- What was hard and how I got past it: reading which tool ChatGPT really called when it shows no
  arguments; the live log and the widget captions told me.
- What I will learn next on my own: reading traces and metrics in the Cloudflare dashboard, and fixing
  the gap where ChatGPT's confirmations look like errors.
