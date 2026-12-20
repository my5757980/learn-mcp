# Implementation Plan: Step 17, Testing, Evals and Observability

**Spec**: [spec.md](./spec.md) · **Date**: 2026-12-12

## Summary

Copy step 16, then add what proves the server keeps working: a CI workflow for the step, an eval set
with an `npm run evals` script, a richer tool-call log line, traces with custom spans, an
`ARCHITECTURE.md` with a check that blocks a crossing, and `OBSERVABILITY.md`. No tool changes
behaviour unless the learner approves it after the eval review.

## Technical context

TypeScript (strict) on Cloudflare Workers, `agents` `createMcpHandler` with MCP SDK v2, Zod 4, Better
Auth, Neon through Hyperdrive, D1, KV, Durable Objects, Queues, Workflows, Vitest with
`@cloudflare/vitest-plugin`. The Claude API (Messages API with tools, and the MCP connector) is used
only by the eval script, from the learner's computer, never by the Worker.

## Decisions

1. **Copy and resources.** Step 16 is copied as AGENTS.md "Copying a step" says, onto Cloudflare
   account 3 (beside step 16). `compatibility_date` stays 2026-12-06, the newest the installed runtime
   accepts (today, 2026-12-12, stops it, as in step 16). The call limit gets its own `namespace_id`
   (1017), so steps 16 and 17 never share a counter. The Neon branch `step-17` comes from `step-16`.
2. **One line per tool call, richer.** The existing `tool.audit` line gains `errorType`: for a refused
   or failed call, a fixed category (`tool_error`, `input_required`, `rate_limited`,
   `insufficient_scope`) or, for a thrown error, the error's class name, never its message. One line per
   call keeps the count of lines equal to the count of calls.
3. **Traces.** `observability.traces.enabled` in `wrangler.jsonc` turns on Cloudflare's automatic spans
   (fetch, D1, KV, Durable Objects, queues). Custom spans from `tracing.enterSpan` (`cloudflare:workers`)
   wrap the three places the README names, each in the one module that already owns that work:
   `neon.transaction` in the tenant router, `queue.send` where messages are sent, and
   `workflow.create` and `workflow.status` where the Workflow is started and read. Span attributes are
   IDs and counts only (the company, the access mode, the tool, the row count), never values.
4. **Evals.** `evals/tool-choice.json` holds the 30 prompts. `scripts/evals.ts` (`npm run evals`) uses
   the Anthropic TypeScript SDK: part 1 lists the staging server's tools through MCP as the made-up
   manager and staff member and sends each prompt with its asker's definitions, scoring the first call
   of the expected tool (no tool runs); part 2 sends a few read-only prompts with the staging server
   attached through the MCP connector, with the asker's access token. The key and the tokens come from
   `.dev.vars`; nothing is printed but results. The scorer is `evals/tool-choice-score.ts` (step 8
   already has `evals/score.ts`), pure and tested, and `test/evals/eval-set.test.ts` checks the set
   against the server's tools/list. **Decided 2026-12-12:** the learner has no Claude API credits, so
   the script is written and dry-run only, and the complete manual pass in claude.ai and ChatGPT
   (FR-004) is the result, on the same claude.ai account as the earlier steps.
5. **Architecture rules from the code.** Today the driver `pg` is imported only in
   `src/sales/db.ts`, which alone opens transactions and calls `set_config`; Durable Object names come
   only from `tenantObjectName`, KV keys only from `tenantKey`; secrets are read in a few known files.
   These become the proposed rules, and the learner decides each. The check is a bash script with
   `grep` and an allowlist per rule; `set -euo pipefail` and an explicit check of each folder make a
   missing folder or a failed search fail the run.
6. **CI.** `.github/workflows/step-17-tests.yml`, copied from step 15's (PostgreSQL 16 and pgvector on
   the runner; the tests start their own cluster from `PG_BIN`), plus a step for the architecture check.
   It runs on pushes and pull requests that change the step.
7. **Verification at four levels** (added on 2026-12-20, US7). The bootcamp leaves four choices to the
   learner. On 20 December 2026 the learner chose the first three and left the fourth to Claude Code's
   recommendation:
   - *The driver: Playwright.* It costs nothing, it already drives the learner's signed-in browser here,
     and the same check can run again. Claude in Chrome would need an extension and a new sign-in, and
     Chrome DevTools for agents a new install.
   - *The answers: Google Sheets*, from the seed rows that `npm run oracle:rows` exports.
   - *The match rule: exactly equal*, money to the cent.
   - *The cases:* ten questions about the seeded year (December 2025 to November 2026), because those rows
     never change, while the live checks add orders dated the day they run.

   The comparison is `scripts/oracle.ts` (the sign-ins, the calls, the report) over
   `scripts/oracle-cases.ts`, which is pure and tested: the cases, the reading of `oracle.md` and the match
   rule. It holds no right answer. Two new made-up companies on this step's own server get the seed rows;
   `scripts/live-sign-in.ts`, copied back from step 18, signs their people in through the real OAuth flow.
   The Worker's code doesn't change, so the tag `step-17-done` stays where it is and VERIFICATION.md names
   the commit and the deployed version it checked.

## Files

- New: `ARCHITECTURE.md`, `OBSERVABILITY.md`, `scripts/check-architecture.sh`, `scripts/evals.ts`,
  `evals/tool-choice.json`, `evals/tool-choice-score.ts`, `evals/results.md`, `src/observability/spans.ts`, tests for the scorer, the
  log line and the spans, `.github/workflows/step-17-tests.yml` (repo root)
- Changed: `src/security/audit.ts` (errorType), the tenant router, the queue and Workflow callers (the
  spans), `wrangler.jsonc`, `package.json` (scripts and the Anthropic SDK as a dev dependency),
  `.dev.vars.example` (`ANTHROPIC_API_KEY`, empty)

- Added on 2026-12-20: `VERIFICATION.md`, `verification/` (`oracle.md`, the exported rows, the last
  comparison and the browser's screenshots), `scripts/live-sign-in.ts`, `scripts/oracle-rows.ts`,
  `scripts/oracle-cases.ts`, `scripts/oracle.ts` and `test/build/oracle-cases.test.ts`

## Risks

- **Claude API credits.** Without them the automated run can't happen; the manual pass then covers all
  30 prompts, and claude.ai's weekly limit may not allow 30 more chats this week (NOTES.md records it).
- **Memory.** On this 4 GB computer the full run goes in memory-sized batches, never beside the browser.
- **CI time.** The full suite takes minutes on a runner; it runs only when the step changes.
