---
id: 074
title: Generate step 05 tasks
stage: tasks
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-05", "tasks", "postgres", "neon", "testing", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/074-generate-step-05-tasks.tasks.prompt.md
tests:
 - none run (task generation only)
---

## Prompt

/sp.tasks

(No arguments. During the turn, the learner ran /model and /effort, then sent:)

continue

## Response snapshot

Wrote `specs/step-05-relational-databases/tasks.md`: 69 tasks in 8 phases, with tests first.

| Phase | Tasks |
| --- | --- |
| Setup | T001 to T010 |
| Foundational | T011 to T023 |
| US1, the design (MVP) | T024 to T037 |
| US2, the questions | T038 to T044 |
| US3, explaining the design | T045 to T052 |
| US5, security, done before the deploy | T053 to T056 |
| US4, deploy and the clients | T057 to T064 |
| Polish | T065 to T069 |

Checked against step 04 before writing:
- **The copy follows step 04's pattern**:
  - The copy plan comes first.
  - `worker-configuration.d.ts` isn't copied, because `npm run typecheck` (`wrangler types &&
    tsc`) regenerates it.
  - The D1 database is created in Setup, with approval, after `wrangler d1 list`.
  - Its remote migrations are applied at the deploy.
- **The shared test helpers survive**: `call`, `ToolCall` and `pause` live in
  `test/helpers/notes.ts`, which kept tests import. So they move to `test/helpers/mcp-client.ts`
  before that file is deleted.
- **The test bindings and the person helper**: test-only bindings go in `test/env.d.ts` (the
  `Cloudflare.Env` interface). `seedPerson({ userId, orgId, role })` returns
  `{ identity, token }`, for `connectClient("modern", { token })`.
- **Step 04's wording is mirrored** for the Reflection (options, the learner picks), the secret
  scan, and the dry run.

Design choices made in the tasks:
- **The order of the test Postgres work**:
  1. The global setup starts the server first.
  2. A socket test from workerd must pass before anything else.
  3. The runner is written test-first.
  4. Only then does the global setup apply the migrations, and turn on the reader's login.
- **One shared Postgres**: it serves every test file, so tests that write use `uniqueOrgId()` or
  rolled-back transactions. The fixture companies `fixture-a` and `fixture-b` are loaded once.
- **The real `0002` SQL** reaches workerd through a `TEST_PG_MIGRATIONS` binding, read in Node,
  as step 04 does for D1 with `TEST_MIGRATIONS`.
- **`withReadOnly`'s `query()`** always sends the company as `$1`. `catalog()` sends no values,
  and only the schema description uses it.
- **Node 26 type stripping**: only erasable syntax, `import type`, `.ts` extensions, and
  `import pg from "pg"`.
- **On Windows**, `wrangler secret put` is started with `shell: true`. The arguments are fixed,
  and the URL goes through standard input.
- **NOTES.md** is written as the work goes, one README prompt at a time, not from a separate
  drafts file.

Validation: 69 of 69 lines in the checklist format. The IDs run in order. Story labels appear only
in the story phases. No placeholders are left.

## Outcome

- ✅ Impact: step 05 can be built task by task. The MVP is Setup, Foundational and US1, with US2
  for the first useful tool.
- 🧪 Tests: none run. The plan has 15 test files, three of them new beyond plan.md's list.
- 📁 Files: tasks.md, and this record.
- 🔁 Next prompts: `/sp.implement`, starting with T001's copy plan. `/sp.analyze` is optional.
- 🧠 Reflection: reading the step 04 helpers first caught a deletion that would have broken four
  kept test files.

## Evaluation notes (flywheel)

- Failure modes observed:
  - The first draft put the migrations in the global setup before the runner existed.
  - It deleted `test/helpers/notes.ts` along with the shared `call()` helper.
  - It named a scratchpad path that no longer exists.

  All three were fixed before the final version.
- Graders run and results (PASS/FAIL): format check PASS (69/69, sequential, labels per phase)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): read the previous step's test helpers before writing
  the first draft of the task list.
