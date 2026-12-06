---
id: 094
title: Review fix, redeploy and reflection
stage: green
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-06", "implement", "end-of-step-review", "codex", "compare-designs", "redeploy", "reflection", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-06-neon-production/src/sales/compare.ts (each spreadsheet query counts its rows before LIMIT 500; a cut side is named in the message, and a key missing from it is not listed as a difference)
 - step-06-neon-production/test/compare-designs.test.ts (new test: 505 extra spreadsheet customers)
 - step-06-neon-production/NOTES.md (Test section, End-of-step review with both rounds, the redeploy, the submission checklist, the second review in Credits, the Reflection, the summary at the top)
 - specs/step-06-neon-production/contracts/mcp-tools.md ("Changed while building (T082)" for compare_designs)
 - specs/step-06-neon-production/tasks.md (T081 to T084 marked done)
 - history/prompts/step-06-neon-production/094-review-fix-redeploy-and-reflection.green.prompt.md
tests:
 - test/compare-designs.test.ts: the new test failed on the old code (the message said "Every row was compared"), then 16 of 16 passed with test/query-check.test.ts (76 tests in all); typecheck clean
 - npm test: 502 tests in 32 files passed (306.4 s)
 - redeploy: version 987e0d45-f1fd-4960-a02a-a4677dbe37b2, 4020.14 KiB (715.38 KiB gzip), startup 145 ms
 - live after the redeploy: 401 without a token; the test account listed 7 tools, two pages of orders with no repeat, the summary by month, describe_schema, answer_business_question three times and compare_designs
 - secret scan over 121 files (everything git would add for step 06, its specs and its prompt records): no secret, only the 14 known harmless matches
---

## Prompt

continue

(After the local commands /model, set to Opus 5.5, and /effort, set to max. Later in the same
turn, the learner answered four questions:
- "Kya ye fix live server par deploy kar doon?" (the compare_designs fix from Codex's review):
  "Haan, deploy karo (Recommended)"
- Reflection, line 1 (what I learned): "Row-level security"
- Reflection, line 2 (what was hard and how I got past it): "Proving the checks work"
- Reflection, line 3 (what I will learn next on my own): "Multi-tenancy (step 07)")

## Response snapshot

- **Codex's finding, tests first.** `compare_designs` read up to 500 rows a side, but only the
  normalized side counted its rows before that limit. A new test with 505 extra spreadsheet
  customers failed on the old code. Each spreadsheet query now adds `count(*) OVER ()`, the cut
  side is named in the message, and a key missing from a cut side is no longer listed. The count
  is stripped from the answer. `get_sales_summary` was checked for the same gap: it already
  reports the groups left out.
- **NOTES.md**: the Test section (T081); the End-of-step review with round 1 (Claude), round 2
  (Codex CLI 0.162.1, gpt-6-luna, read-only, grades 8 / 9 / 8, one medium finding) and the grades
  after both rounds (9.5 / 9.5 / 9.5) (T082); the README's submission checklist and the secret
  scan (T083); the Reflection, from the learner's three picks (T084).
- **Redeploy** after the learner's yes, then the live checks again.
- Left open: T079's dashboard metrics (the learner's), and T085's hand-off.

## Outcome

- ✅ Impact: compare_designs never again claims every row was compared when the spreadsheet side
  was cut; the live server runs the fix; NOTES.md is complete apart from the Hyperdrive metrics.
- 🧪 Tests: red then green for the new case; 502 of 502 in the full suite; live checks passed.
- 📁 Files: listed above.
- 🔁 Next prompts: the learner opens the Hyperdrive metrics for learn-mcp-step-06 and reports the
  query counts and the cache status (T079); then the learner reads the diff, commits, tags
  step-06-done and pushes in GitHub Desktop (T085).
- 🧠 Reflection: a second reviewer that only reads the code still found a real gap, in a limit
  the demo data never reaches, because it compared the two sides of one function.

## Evaluation notes (flywheel)

- Failure modes observed: a truncation check written for one side of a comparison and not the
  other; the round-1 review read the tenant paths closely but not the comparison's limits.
- Graders run and results (PASS/FAIL): new compare_designs test FAIL before the fix, PASS after;
  typecheck PASS; full suite PASS (502); live checks after the redeploy PASS; secret scan PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): when a query has a LIMIT, grep for its pre-limit count
  in the same change, on every side that feeds a comparison.
