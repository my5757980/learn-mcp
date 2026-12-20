# Feature Specification: Step 17, Testing, Evals and Observability

**Feature folder**: `step-17-testing-and-observability/` · **Created**: 2026-12-12 · **Status**: Draft
**Input**: the step 17 README (Stockroom's ask, the seven prompts and the submission checklist) and the
step 16 server.

Stockroom ships changes every week and can't afford a reworded tool description that silently breaks a
customer's workflow. It wants tests, evals and logs that catch it first.

## Starting point

Step 16's server, copied: 31 tools, widgets, skills, Durable Objects, Queues, a Workflow, Tasks and
Events, scopes, confirmations and an audit log. It already has 118 Workers test files (unit,
integration over MCP as made-up people, and the cross-tenant suite) and 16 Node widget files, and one
`tool.audit` log line per tool call. Steps 8 to 15 each have a CI workflow at the repo root; step 16
has none.

## User stories

### US1, A test plan (P1)
The learner can say what each kind of check catches that the others don't: unit tests, integration
tests over MCP, isolation tests, evals, logs and traces. The plan is in NOTES.md.

### US2, Tests on every push (P1)
Every push that changes the step runs the typecheck, the Workers suite (including the cross-tenant
suite), the Node widget suite and the architecture check on GitHub Actions, and the run is green.

### US3, An eval set (P1)
`evals/` holds 30 realistic prompts from a sales manager and staff, each with the expected tool,
arguments and widget. `npm run evals` runs in two parts:
1. **Choice only:** the tool definitions come from the staging server's `tools/list`; each prompt goes
   to the Claude API with them, and the script checks which tool and arguments the model picks, without
   running anything.
2. **Connector run:** a few read-only prompts with the staging server attached through the Claude
   API's MCP connector, which really runs the tools it calls.

It writes a results table. The results drive a review of the whole tool set (overlapping or confused
tools; the learner decides each change), and a manual pass in claude.ai and ChatGPT records pass or
fail per client. Without Claude API credits, a complete manual pass (all 30 prompts in both clients,
first-pass and final results) replaces the automated run, the script is still written, and NOTES.md
says why.

### US4, Seeing what the server did (P1)
Every tool call writes one structured JSON log line (tool, the person's ID, the company, the request
ID, duration, outcome and error type), never a secret, an email, a name or the arguments. Workers Logs
and traces are on, custom spans wrap the Neon, queue and Workflow calls, and OBSERVABILITY.md says
where to look when something breaks.

### US5, Architecture is the control (P1)
`ARCHITECTURE.md` lists the server's boundaries, each chosen by the learner. `scripts/check-architecture.sh`
fails, naming the rule, file and line, when a change crosses one; it also fails when a folder is
missing or a search fails, and its top comment says what it can't catch. A deliberate driver import in
a tool makes it fail; NOTES.md shows that output, and the import is undone.

### US6, Live proof (P1)
The step deploys as `learn-mcp-step-17` with its own resources. Calls from Claude and ChatGPT show in
the logs, a trace and the metrics. `claude.png` and `chatgpt.png` show passing CI, the eval results and
a trace of a tool call from a client.

### US7, Verified at four levels (P1, added on 2026-12-20)
The bootcamp added instruction 8 to this step after the step was tagged. `VERIFICATION.md` says what ran at
each of the four levels in `docs/agentic-app-verification.md` (source code, automated tests, the running
app in a real browser, and business answers compared with an oracle), with the result and the evidence for
each, what failed and what changed, and what it doesn't prove. The oracle (`verification/oracle.md`) is
ten business questions about the seed data whose answers the learner works out in a spreadsheet, so that
they come neither from the server's code nor from an agent.

**Acceptance**
1. Given an oracle case with no answer yet, when `npm run oracle` runs, then it names the case, calls no
   tool and shows no answer of the server.
2. Given every answer, when it runs, then it signs in as the made-up people, calls one tool for each case
   over MCP, and prints the oracle's answer beside the server's for each case that doesn't match.
3. Given a question that shows a widget, when an agent asks it in claude.ai as that made-up person, then
   the widget's figures match the oracle, and the screenshot and any console error are kept.

## Functional requirements

- **FR-001** The step is a copy of step 16 with its own Worker, D1, KV, queues, Workflow, Hyperdrive
  configurations, Neon branch `step-17`, secrets and call-limit counter.
- **FR-002** A CI workflow runs on every push or pull request that changes the step: `npm ci`, the
  typecheck, `npm test` (both suites) and `scripts/check-architecture.sh`.
- **FR-003** `evals/` has exactly 30 prompts, each with an ID, the asker (manager or staff), the expected
  tool, the expected arguments (the keys that matter), the expected widget or none, and whether it is
  read-only.
- **FR-004** `npm run evals` reads `ANTHROPIC_API_KEY` from `.dev.vars` (never printed), runs the
  choice-only part for all 30 and the connector part for read-only prompts only, and writes
  `evals/results.md`. Without a key it stops with a clear message and runs nothing.
- **FR-005** The scoring is a pure function with its own tests: a tool matches by name, and arguments by
  the expected keys and values.
- **FR-006** The tool-call log line has the fields of US4 and an `errorType` that is a category or an
  error class name, never an error message. A test checks that no log line holds an email, a name, a
  token or an argument value.
- **FR-007** `wrangler.jsonc` turns on logs and traces. Custom spans name the work (for example
  `neon.transaction`, `queue.send`, `workflow.create`) and carry only IDs and counts.
- **FR-008** `scripts/check-architecture.sh` checks every rule in `ARCHITECTURE.md` that a search can
  check, exits non-zero with `rule, file:line` for each crossing, and exits non-zero when a folder it
  needs is missing or a search errors.
- **FR-009** No rule and the code it governs change in the same commit.
- **FR-010** NOTES.md starts with the live `/mcp` URL and ends with the learner's Reflection.
- **FR-011** `npm run oracle:rows` writes the seed rows the answers are worked out from
  (`verification/seed-rows.csv` and `verification/products.csv`) with plain selects: no sum, no count and
  no ranking.
- **FR-012** `verification/oracle.md` has at least ten questions, among them a money total, a ranking, a
  date edge, an empty result and a request from the other company. The learner works out every answer and
  says how. Money matches to the cent, names and their order match, and counts are exact.
- **FR-013** `npm run oracle` compares the tools' structured results with the oracle (US7, acceptance 1
  and 2) and exits with 1 on any mismatch. One more case must not match, and the run fails if it does:
  it shows that the comparison can catch a wrong answer.
- **FR-014** The browser check uses the deployed server in claude.ai, driven with Playwright, as made-up
  people only. The learner signs in; no agent types or reads a password.
- **FR-015** After a mismatch no code changes until the learner has read it and decided which side is wrong.

## Success criteria

- **SC-001** Every Workers and Node test passes locally and in CI, and the typecheck passes.
- **SC-002** The architecture check passes on the step and fails on the deliberate driver import.
- **SC-003** `evals/results.md` has the automated results (or a complete manual pass) and the manual
  pass in both clients, with each failure explained.
- **SC-004** A tool call from Claude or ChatGPT shows in the logs and as a trace with the custom spans.
- **SC-005** No log line or span holds a secret, an email, a name or an argument value.
- **SC-006** All ten oracle cases match in the tool's structured result and, where the question shows a
  widget, on the screen, or VERIFICATION.md explains the mismatch and what was changed.

## Out of scope

- Exporting telemetry to an outside backend (Sentry, Datadog), alerting and load tests.
- New tools or behaviour; only tool-set changes the learner approves after the eval review.
