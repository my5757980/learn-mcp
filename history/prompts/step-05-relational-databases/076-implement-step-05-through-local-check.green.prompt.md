---
id: 076
title: Implement step 05 through local check
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-05", "implement", "mcp-tools", "normalization", "security-review", "neon", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-05-relational-databases/src/sales/questions.ts
 - step-05-relational-databases/src/sales/schema-info.ts
 - step-05-relational-databases/src/sales/compare.ts
 - step-05-relational-databases/src/tools/answer-business-question.ts
 - step-05-relational-databases/src/tools/describe-schema.ts
 - step-05-relational-databases/src/tools/compare-designs.ts
 - step-05-relational-databases/src/tools/results.ts
 - step-05-relational-databases/src/server.ts
 - step-05-relational-databases/scripts/reader-password.ts
 - step-05-relational-databases/test/describe-schema.test.ts
 - step-05-relational-databases/test/compare-designs.test.ts
 - step-05-relational-databases/test/db-errors.test.ts
 - step-05-relational-databases/test/contract.test.ts
 - step-05-relational-databases/test/capabilities.test.ts
 - step-05-relational-databases/NOTES.md
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/076-implement-step-05-through-local-check.green.prompt.md
tests:
 - npm run typecheck (clean)
 - npm test (243 passed in 24 files, 178 s; the 3 tests of the removed password hash then went with it, leaving 240 in 23 files)
 - npx wrangler deploy --dry-run (Total Upload 3980.09 KiB, gzip 706.65 KiB, against a 64 MiB limit)
 - local check on npm run dev against the dev branch (all three sales tools answered)
---

## Prompt

haaaaaa

(The learner's yes to "Dobara chala dun?", to run the pre-deploy checks again after they stopped
for low memory. It continued the /sp.implement run that the learner started with "haaaa", whose
arguments were: "Start from T001. Ask the learner before creating the D1 database, setting
secrets, running anything on the step-05 branch, and deploying.")

## Response snapshot

The run reached the deploy gate: T001 to T057 are done, and T058 to T064 each wait for the
learner's yes.

- **US2 (T038 to T044)**: `answer_business_question`, with ten fixed questions, a strict input,
  and messages for cut and empty answers.
- **US3 (T045 to T052)**:
  - `describe_schema` reads the design from the Postgres catalog, with the company's row counts and
    order dates.
  - `compare_designs` runs six questions on the flat spreadsheet and on the normalized tables.
    It explains every difference from `staging.resolved_conflicts`, and covers the insert and
    delete anomalies for `unsold_products`.
  - The contract tests cover four tools, and `NOTES.md` has the prompt 6 section.
- **US5 (T053 to T056)**:
  - `test/db-errors.test.ts` covers a closed port and an unknown user, and runs the tools through
    `withEnv` with a broken `DATABASE_URL`.
  - The contract test checks the SC-007 inputs. Step 04's `cursor` is named as the one exception.
  - The security review checked every one of the 24 fixed queries for the company as `$1`. The
    secret scan found only harmless matches.
  - Sending the reader's password as a SCRAM hash was tried. Neon refused it ("Neon only supports
    being given plaintext passwords"), so the change was undone, and it is recorded as a known
    limit. The dev reader password was set again, and a read-only login was confirmed.
  - The pre-deploy checks were rerun after a memory stop.
- **T057**: a script in the scratchpad did the Inspector's OAuth flow on the local Worker. It
  signed up a made-up account, seeded its company on `dev`, and called all three tools, which
  took 2.7 s to 4.6 s locally.

## Outcome

- Impact: the three read-only sales tools work locally against Neon. The step is ready to deploy.
- Tests: typecheck clean. 243 tests passed, then 240 after the removed hash test. The dry-run
  bundle is 3.9 MiB.
- Files: listed above. `.dev.vars` was rewritten by `npm run db:reader` (git-ignored, never
  printed).
- Next prompts: the learner's yes or no for T058 (remote D1 migrations and `BETTER_AUTH_SECRET`),
  T059 (`.env.live`, `db:migrate:live` and `db:reader:live` on the `step-05` branch) and T060
  (deploy).
- Reflection: check a provider's own docs or behaviour before a security change. Neon's control
  plane refuses pre-hashed passwords, unlike plain Postgres.

## Evaluation notes (flywheel)

- Failure modes observed:
  - A background run was stopped for low memory, on a 3.9 GB machine.
  - An assumed bundle limit (3 MB) was out of date. The docs give 64 MiB uncompressed.
- Graders run and results (PASS/FAIL): vitest PASS, typecheck PASS, dry run PASS, local check PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): run heavy commands in the foreground, one at a time,
  on this machine.
