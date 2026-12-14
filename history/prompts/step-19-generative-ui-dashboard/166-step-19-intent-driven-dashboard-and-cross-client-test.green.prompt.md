---
id: 166
title: Step 19 intent-driven dashboard and cross-client test
stage: green
date: 2026-12-14
surface: agent
model: claude-opus-5-5
feature: step-19-generative-ui-dashboard
branch: main
user: Muhammad Yaseen
command: continue
labels: ["step-19", "generative-ui", "dashboard", "widget-library", "mcp-apps", "evals", "cross-client", "claude-ai", "chatgpt", "tenant-isolation", "production"]
links:
  spec: specs/step-19-generative-ui-dashboard/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-19-generative-ui-dashboard/spec.md, plan.md, tasks.md
 - step-19-generative-ui-dashboard/ (copied from step 18 in 79519a4, set up as learn-mcp-step-19, production only, in 29f3d89)
 - step-19-generative-ui-dashboard/src/dashboard/catalog.ts, forecast.ts, parts.ts, periods.ts, schema.ts, text.ts (new); src/tools/show-sales-dashboard.ts (new); src/tools/get-sales-summary.ts, get-report-status.ts, src/server.ts, src/version.ts, src/widgets/resources.ts
 - step-19-generative-ui-dashboard/widgets/lib/ (Panel, KpiCard, DataTable, BarChart, Field, ReportSummary, data.ts; new), widgets/dashboard/ (new), the four older screens rebuilt on the library, widgets/shared/styles.css
 - step-19-generative-ui-dashboard/src/skills/monthly-sales-review/SKILL.md (1.1.0)
 - step-19-generative-ui-dashboard/evals/dashboard-intents.json, evals/dashboard-score.ts (new); scripts/evals.ts (--set dashboard); scripts/check-architecture.sh; scripts/widget-bundles.ts
 - step-19-generative-ui-dashboard/scripts/isolation-live.ts (both companies' dashboards before and after the order)
 - step-19-generative-ui-dashboard/test/dashboard/, test/evals/dashboard-score.test.ts, dashboard-set.test.ts, test/widgets/dashboard.test.tsx (new); test/events/extension.test.ts (reads SERVER_VERSION) and other updated tests
 - .github/workflows/step-19-tests.yml (new)
 - step-19-generative-ui-dashboard/DASHBOARD.md (new), CHANGELOG.md (1.1.0), OBSERVABILITY.md, RELEASE.md (the four queues in the one-time setup), TEST-PLAN.md (sections 1, 4, 5, 6 and 7 filled)
 - step-19-generative-ui-dashboard/NOTES.md, claude.png, chatgpt.png (new)
 - history/prompts/step-19-generative-ui-dashboard/166-step-19-intent-driven-dashboard-and-cross-client-test.green.prompt.md
tests:
 - npm run typecheck: passes, including after the isolation-live.ts change
 - npm run isolation:production: 23 of 23 cross-tenant checks pass, 3 of them new for the dashboard (company A's dashboard counts and lists order #1201; company B's is unchanged; the staff member sees company A's figures)
 - npm run evals -- --set dashboard --dry-run and npm run evals -- --dry-run: every prompt's tool is in production's list (29 tools for the manager and for staff); no API key, so no run through the Claude API
 - Workers tests three files at a time on this 4 GB computer (the 14 dashboard, eval and contract files first, then the rest of the 111 files in batches)
 - Manual pass on production 1.1.0: claude.ai 15 of 20 and ChatGPT 17 of 20 dashboard prompts; the dashboard screen rows (order of parts, arrows, tables, dashed forecast, period switch without a new message) and the text fallback pass in both; company B's dashboard shows only company B in both
 - Privacy, NUL and invisible-character scans before each commit
---

## Prompt

Verbatim, in order (the first two came between step 18's tag and the start of step 19):

- "short mayyyy batoooo"
- "achaa ya tum kia bol rahayy hoo 17 jan ka submit karnaaa date to kal 13 dec tak thii ya tum nay kahaa sayy nikala haii 17 janawaryy short may batooo"
- "achaaa chaloo theek haiii ab agayyy step continuee karoo shuruu karooo"
- Answer to the first question: "Haan, sab karo (Recommended)" (Claude copies the step, creates the
  resources, deploys to production, runs the claude.ai and ChatGPT checks, then commits, tags and
  pushes to the fork).
- "short mayyyy batooo"
- A paste of terminal output (not reproduced here).
- A paste of the `npm run db:connector:production` output (not reproduced here; it holds no password).
- "kar dia band karo ab continue"
- Pastes of two `npm run secrets:production` runs: the first stopped because the queues didn't exist
  yet, the second deployed (not reproduced here).
- Reflection answers: "Approved parts, server data"; "ChatGPT hides arguments"; "Stripe billing
  (step 20)".

## Response snapshot

- Copied step 18 into step 19 as its own Worker (`learn-mcp-step-19`, production only, because the
  account had room for only two more Hyperdrive configurations), with its own D1, KV, Neon branch,
  queues, Workflow and secrets on Cloudflare account 3; the learner ran the Hyperdrive and secret
  commands in their own terminal.
- Designed the dashboard (`DASHBOARD.md`): ten intents mapped to tools, skills and widgets, and nine
  approved parts the model can choose from, with period presets and a least-squares forecast.
- Built a widget library and a fifth screen, the dashboard, and moved the four older screens onto the
  library; added `show_sales_dashboard` (read-only, the company only from the token), updated the
  `monthly-sales-review` skill and `get_sales_summary`'s description, and released 1.1.0.
- Wrote a 20-prompt dashboard eval set with a scorer, added dashboard checks to the live isolation
  script (23 of 23 pass), and ran the 20 prompts by hand in claude.ai and ChatGPT, proving each call
  from the server's log with `cf o11y telemetry query`.
- Saved claude.png and chatgpt.png (two intents, two different dashboards each, cropped), filled
  TEST-PLAN.md, added the queues to RELEASE.md, and wrote NOTES.md (URL first, where generative UI
  helped and where a fixed screen was better, Reflection last).

## Outcome

- ✅ Impact: Stockroom's sales assistant now builds a dashboard from the question in both clients, with
  live data for the caller's company only; ChatGPT chose it for 11 of the 13 dashboard intents,
  claude.ai for 8.
- 🧪 Tests: typecheck, the Workers tests in batches, the live cross-tenant checks (23 of 23), the eval
  dry runs, and the manual pass (15 and 17 of 20).
- 📁 Files: the step 19 folder, its spec, the CI workflow, screenshots and NOTES.md.
- 🔁 Next prompts: the learner adds the GitHub secrets (step 18's T012), records the defence videos
  (steps 4, 8, 10, 15 and 18) and submits the form by 17 January 2027; then step 20.
- 🧠 Reflection: generative UI pays off for questions with several views; for one view, a fixed screen
  is as good and more predictable, and both models mostly knew the difference.

## Evaluation notes (flywheel)

- Failure modes observed: claude.ai (Haiku 5.5) answered D06, D09, D10 and D11 with fixed tools;
  both clients answered D03 with two charts; ChatGPT split D08's orders into a separate call and
  answered D14 with `answer_business_question`; neither client declares Tasks, so D18 was refused with
  `needs_tasks`; ChatGPT showed "Network error" on its first D01 attempt although the server answered;
  the first deploy failed because the queues didn't exist; step 18's events test still expects
  version 1.0.0.
- Graders run and results (PASS/FAIL): manual pass on production, claude.ai 15 of 20 and ChatGPT 17 of
  20; live cross-tenant checks PASS (23 of 23); eval dry runs PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): say in `show_sales_dashboard`'s description that "this
  month so far with the latest orders", "since we started" and "my draft and my import together" are
  dashboard questions, then re-run D06, D09, D10 and D11 in claude.ai.
