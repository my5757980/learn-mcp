# Tasks: Step 17, Testing, Evals and Observability

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: Setup

- [X] T001 Copy step 16 into `step-17-testing-and-observability/` (no README, NOTES, SECURITY.md,
  screenshots, node_modules, .wrangler, .dev.vars or .env.live), rename `learn-mcp-step-16` to
  `learn-mcp-step-17` everywhere, call-limit `namespace_id` 1017, `npm ci`, typecheck.
- [X] T002 Neon branch `step-17` from `step-16` in `learn-mcp-2`; `.env.live` written without printing.
- [X] T003 Account 3: D1 `learn-mcp-step-17-auth` (migrations applied), KV, four queues, two Hyperdrive
  configurations, the two secrets, and a fresh `.dev.vars`.

## Phase 2: US1, the test plan

- [X] T004 The test plan in NOTES.md: each tool, resource, widget, Durable Object, queue consumer,
  Workflow, task and event, auth and isolation, and what unit tests, integration tests, isolation
  tests, evals and traces each catch.

## Phase 3: US4, observability

- [X] T005 `errorType` in the `tool.audit` line; a test that no log line holds an email, a name, a token
  or an argument value.
- [X] T006 `src/observability/spans.ts` and the spans `neon.transaction`, `queue.send`,
  `workflow.create`, `workflow.status`; traces on in `wrangler.jsonc`; a test that the spans run and carry
  only IDs and counts.
- [X] T007 OBSERVABILITY.md: where to look (Workers Logs queries, traces, metrics, the audit table) for
  common failures.

## Phase 4: US5, architecture

- [X] T008 Propose the rules from the code; the learner decides each; write ARCHITECTURE.md.
- [X] T009 `scripts/check-architecture.sh`; run it; then a deliberate driver import in one tool, the
  failure recorded in NOTES.md, and the import undone.

## Phase 5: US2, CI

- [X] T010 `.github/workflows/step-17-tests.yml` (typecheck, both suites, the architecture check).

## Phase 6: US3, evals

- [X] T011 `evals/tool-choice.json`: 30 prompts (manager and staff) with tool, arguments, widget and
  read-only flag.
- [X] T012 The scorer in `evals/tool-choice-score.ts` (step 8 already has `evals/score.ts`) and its tests.
- [X] T013 `scripts/evals.ts` (`npm run evals`): choice-only for all 30, the connector run for read-only
  prompts, `evals/results.md`; stops with a message when there is no key.
- [X] T014 The run (or the complete manual pass without credits), the tool-set review with the
  learner's decisions, and the manual pass in claude.ai and ChatGPT. (The complete manual pass on
  2026-12-12, in evals/manual-pass.md; the learner left each review decision to Claude's recommendation.)

## Phase 7: US6, proof and hand-off

- [X] T015 The full test run in memory-sized batches; typecheck. (Both in CI, run 49002623869: free
  memory stayed under the 650 MB a local batch needs.)
- [X] T016 Deploy; made-up people; calls from Claude and ChatGPT; logs, a trace and the metrics.
  (Versions 4427b51e and 37873a4c; the dashboard's logs, a trace of ChatGPT's compare_designs call and
  the metrics in NOTES.md.)
- [X] T017 Push; CI green; screenshots `claude.png` and `chatgpt.png` (passing CI, eval results, a trace).
  (Run 49002623869; also ci.png, evals.png, logs.png, trace.png, trace-log.png and metrics.png.)
- [X] T018 NOTES.md (live URL first, Reflection last, chosen by the learner); scans; commit, tag
  `step-17-done`, push to the fork (the learner said yes on 2026-12-12).

## Phase 8: US7, verification at four levels (added on 2026-12-20)

(L) marks what only the learner does.

- [x] T019 `scripts/live-sign-in.ts`; two made-up companies with the seed rows; `npm run oracle:rows`.
- [x] T020 `scripts/oracle-cases.ts` with its tests, `scripts/oracle.ts`, and `verification/oracle.md` with
  ten questions and no answers; the spreadsheet for the learner.
- [x] T021 (L) Work out every answer in Google Sheets and say how. (24 December, with help that oracle.md
  describes.)
- [x] T022 Run the comparison; list every mismatch and stop until the learner has read them. (No mismatch.)
- [x] T023 The browser check in claude.ai as both made-up managers and the staff member; the learner signs in
  (L). (One mismatch, O06: the learner agreed to name the months in the question.)
- [ ] T024 VERIFICATION.md, NOTES.md, the scans, CI; push to the fork without moving the tag.
