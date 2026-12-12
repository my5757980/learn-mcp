---
id: 164
title: Step 17 testing, evals and observability
stage: green
date: 2026-12-12
surface: agent
model: claude-opus-5-5
feature: step-17-testing-and-observability
branch: main
user: Muhammad Yaseen
command: continue
labels: ["step-17", "testing", "evals", "observability", "traces", "architecture", "ci", "deploy"]
links:
  spec: specs/step-17-testing-and-observability/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-17-testing-and-observability/spec.md, plan.md, tasks.md
 - step-17-testing-and-observability/ (copied from step 16; wrangler.jsonc with step 17's own resources and traces on)
 - step-17-testing-and-observability/src/observability/spans.ts (new), src/security/audit.ts (errorType), src/tenancy/router.ts, src/events/publish.ts, src/events/relay.ts, src/events/consumer.ts, src/tools/bulk-import-orders.ts, src/tools/start-sales-report.ts, src/tools/generate-sales-report.ts, src/tools/get-report-status.ts, src/tasks/extension.ts (spans)
 - step-17-testing-and-observability/test/observability/observability.test.ts (new)
 - step-17-testing-and-observability/OBSERVABILITY.md, ARCHITECTURE.md, NOTES.md (new)
 - step-17-testing-and-observability/scripts/check-architecture.sh, scripts/evals.ts (new); package.json (check:architecture, evals, @anthropic-ai/sdk 1.20.0 as a dev dependency)
 - step-17-testing-and-observability/evals/tool-choice.json, evals/tool-choice-score.ts (new); test/evals/tool-choice-score.test.ts, test/evals/eval-set.test.ts (new)
 - .github/workflows/step-17-tests.yml (new)
 - history/prompts/step-17-testing-and-observability/164-step-17-testing-evals-and-observability.green.prompt.md
tests:
 - test/observability/observability.test.ts: 6 pass
 - test/evals/tool-choice-score.test.ts and test/evals/eval-set.test.ts: 15 pass
 - npm run typecheck: passes
 - bash scripts/check-architecture.sh: passes; fails on a deliberate driver import (R1), on a throwaway file crossing each rule, and with exit 2 on a missing folder
 - npm run evals: stops without a key; npm run evals -- --dry-run: 28 tools for each asker, all 30 prompts' tools listed
---

## Prompt

Verbatim, in order (step 17 began while step 16 waited for claude.ai's limit to reset):

- "to bad sunoo jab is ka time ayaa gaaa kar layy gay is koo is liaa jab tak kaam agayy continue karo naa taakay time zaya na hooo"
- Answers to Claude's questions: evals "to anhii mujay ya confirm karoo zaroori haiii ishiii account par karna haiii meray pass or bhii haii logout kar kayy us par hojayy gaaa pro haii short may ya confirm karo bat mujay phlayyyy"; live work "Haan, sab karo (Recommended)"; commit and push "Haan, karo (Recommended)".
- "yar nahii likin may ya chata huuu sab jab aik hi jaga ho raha hai tooo is hii account par hoo warna confusion ho jayyyy giiii"
- Architecture rules, database: "jo tum recommended kartayy ho wo hii karoo jo hackathone kayy rules kayy accoring haiii hooo"
- Architecture rules, naming and secrets: "ya bhi tum hii recommended karoooo jo hackathone rules kay according haiiii hoooo"
- Claude API credits: "nahii bat sunoo tum tension mat loo jis account par kar rahayy haii sab udar hiii hogaaa ok agar week jab limit poori hojayyy mayyy usi account ko dubara new pro plan resuscribe kar doo gaa open hojay ga fresh ok tention mat loo agay barhoooo"
- "continue"

## Response snapshot

- Spec, plan and tasks for step 17; the step copied from step 16 onto Cloudflare account 3 with its own
  Neon branch, D1 (migrations applied), KV, four queues, two Hyperdrive configurations (caching off),
  call-limit namespace 1017 and fresh secrets; deployed and the made-up people set up.
- `errorType` in every `tool.audit` line (a category or a class name, never a message); traces on, with
  `neon.transaction`, `queue.send`, `workflow.create` and `workflow.status` spans carrying IDs and
  counts only; OBSERVABILITY.md; a test that no log line holds an email, a name, a token or an argument.
- The test plan in NOTES.md; seven architecture rules (the learner delegated the choice to Claude's
  recommendation) in ARCHITECTURE.md with `scripts/check-architecture.sh`, and the deliberate failure
  recorded; the CI workflow.
- The eval set (30 prompts reaching all 28 tools), the scorer and its tests, and `scripts/evals.ts`.
  With no Claude API credits, the script is dry-run only and the manual pass in claude.ai and ChatGPT
  replaces the automated run, on the same claude.ai account.

## Outcome

- ✅ Impact: step 17 live at https://learn-mcp-step-17.yaseen-fde3.workers.dev/mcp with logs, traces,
  the architecture check and the eval set; the manual pass, the full test run, CI, the live proof and
  the tag are still to do.
- 🧪 Tests: the new files pass; the full run is pending.
- 📁 Files: listed above.
- 🔁 Next prompts: the manual pass in both clients, the full run, the commits and CI.
- 🧠 Reflection: still to choose with the learner.

## Evaluation notes (flywheel)

- Failure modes observed: `evals/score.ts` already existed (step 8), so the new scorer got its own file;
  a fake queue producer needed a cast for the typecheck; free memory fell to about 300 MB with other
  apps open, so tests and the browser waited.
- Graders run and results (PASS/FAIL): the new tests, the typecheck and the architecture check pass.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): the manual pass, then the full test run.
