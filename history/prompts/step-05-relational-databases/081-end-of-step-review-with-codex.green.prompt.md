---
id: 081
title: End-of-step review with Codex
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.implement (in progress)
labels: ["step-05", "review", "codex", "secret-scan", "submission-checklist", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-05-relational-databases/src/sales/compare.ts
 - step-05-relational-databases/src/sales/questions.ts
 - step-05-relational-databases/src/tools/compare-designs.ts
 - step-05-relational-databases/src/tools/describe-schema.ts
 - step-05-relational-databases/scripts/owner-url.ts
 - step-05-relational-databases/test/compare-designs.test.ts
 - step-05-relational-databases/test/contract.test.ts
 - step-05-relational-databases/NOTES.md
 - specs/step-05-relational-databases/contracts/mcp-tools.md
 - specs/step-05-relational-databases/quickstart.md
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/081-end-of-step-review-with-codex.green.prompt.md
tests:
 - npm run typecheck (clean, after each round)
 - npm test, round 1 baseline (240 passed in 23 files, 204 s)
 - npm test, after round 1 (241 passed, 285 s)
 - npm test, after round 2 (243 passed, 192 s)
 - npx wrangler deploy --dry-run (3,982.16 KiB, gzip 707.13 KiB)
 - the owner-URL guard, by hand (a made-up pooled address refused, a direct one accepted)
---

## Prompt

continue

(Typed after the session was summarized and the learner set the model and the effort level. It
continued the work the learner approved with "haaaaaaa": the NOTES, the review and the
Reflection.)

## Response snapshot

Task T066, the end-of-step review (Panaversity AI Method), in two rounds:
- **Round 1 (Claude)**, on the code as deployed: typecheck clean, 240 tests passed. Claude read
  every file in `src/sales/`, `src/tools/`, `db/` and `scripts/`, and graded 9, 9, 9. Fixed:
  - `compare_designs` now JSON-quotes stored values in its sentences, as the other tools did. A new
    test gives a customer a name made to break out of quotes and checks both sales tools.
  - `scripts/owner-url.ts` refuses Neon's pooled host: Neon's docs say its pooler doesn't support
    the session-level advisory lock the migration runner holds. The local `.env` and `.env.live`
    were checked to use the direct host, printing only "direct".
  - `describe_schema`'s description names all three staging tables (tool, contract and test).
  - `quickstart.md` writes `BETTER_AUTH_URL` for local work.
- **Round 2 (Codex CLI 0.162.1, gpt-6-luna, high effort)**: run read-only with
  `--ignore-user-config`, its shell, browser and computer tools off, on a bundle of the step's
  files that was scanned for secrets first. It graded 8, 9, 9 and found:
  - (medium) `compare_designs` cut lists silently, because the unranked questions had a fixed
    `LIMIT 20` or 24, so `unsold_products` could miss the never-sold products. Fixed: every
    question takes its row limit as `$4`, `compare_designs` reads up to 500 rows a side and returns
    a `message` naming the lists it cut. Two tests, one of which fails on the old code.
  - (low) `rows_skipped` stopped at 500. Fixed with `count(*) OVER ()`, and the anomaly lists at
    most 20 row numbers.
- After round 2: 243 tests passed, and the dry-run build succeeded. Final grades 9.5, 9.5, 9.5.

Task T067: the README's checklist is a table in NOTES.md (ten items done, the Reflection and the
tag and push the learner's, the form later). The secret scan found no secret, only 3 harmless
matches.

The fixes change what the live server returns, so they need a new deploy, which waits for the
learner's yes.

## Outcome

- Impact: two real gaps closed with tests (silent cuts in `compare_designs`, unquoted stored
  values), and a misconfiguration guard added. The review and the checklist are in NOTES.md.
- Tests: typecheck clean; 243 of 243 pass; the dry-run build succeeds.
- Files: listed above.
- Next prompts: the learner's picks for the three Reflection lines (T068), and a yes or no for
  deploying the fixes.
- Reflection: a second reviewer that reads the code cold finds the edge a test suite built around
  the demo data never reaches, here a month with almost no sales.

## Evaluation notes (flywheel)

- Failure modes observed: a grep of the session transcript for secret-shaped patterns was refused
  by the auto-mode classifier, so the scan was rewritten from scratch instead.
- Graders run and results (PASS/FAIL): vitest PASS, typecheck PASS, dry run PASS, secret scan PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): give the second reviewer an edge-case prompt (empty
  periods, huge companies) as well as the general one.
