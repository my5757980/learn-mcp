---
id: 073
title: Plan step 05 and create Neon
stage: plan
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-05", "neon", "plan", "postgres", "testing", "security", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-05-relational-databases/plan.md
 - specs/step-05-relational-databases/research.md
 - specs/step-05-relational-databases/data-model.md
 - specs/step-05-relational-databases/quickstart.md
 - specs/step-05-relational-databases/contracts/mcp-tools.md
 - specs/step-05-relational-databases/contracts/db-scripts.md
 - specs/step-05-relational-databases/spec.md
 - specs/step-05-relational-databases/checklists/requirements.md
 - history/prompts/step-05-relational-databases/073-plan-step-05-and-create-neon.plan.prompt.md
tests:
 - spike: a throwaway local Postgres 18 cluster (initdb 25 s, start, a SELECT-only role refused on insert, stop)
---

## Prompt

/sp.plan haaa

(This answered "Plan shuru karun, aur Neon par naya project aur do branches (step-05 aur dev) bana
dun?", so it was yes to both. The learner stopped the turn once, after authorizing the Neon CLI in
the browser. Then they ran /model and /effort and sent:)

continue

## Response snapshot

**Neon**, as approved:
- The Neon connector would have returned the owner's password into the chat, so Claude used
  `neonctl` 9.13.0 instead. The learner clicked Authorize in the browser.
- Created the project `learn-mcp` (`aws-us-east-1`, Postgres 18), with the branches `step-05`
  (from `main`) and `dev` (from `step-05`). All creates used `--no-secrets`.
- `projects list` hung until it was run with `--org-id`, no input, and without the DNS preload.

**Checks**:
- The D1 count is 1 of 10.
- Node 26 runs TypeScript directly.
- PostgreSQL 18 is installed locally, and so is Docker.
- `.gitignore` already covers `.env` and `.env.*`.
- Context7 confirmed four facts:
  - Node.js compatibility is on by default from 2026-08-04, so there is no `nodejs_compat` flag.
  - SQL-created Neon roles aren't members of `neon_superuser`, and need 60 bits of password
    entropy.
  - `pg` wants an `error` listener.
  - Miniflare connects a Worker to a TCP server on `127.0.0.1`.
- The spike started a local Postgres 18 cluster, and a SELECT-only role got `permission denied`.

**Artifacts**:
- `research.md` (R1 to R19):
  - `pg`, one Client per call in a `BEGIN READ ONLY` transaction
  - the pooler for the Worker, the direct host for the scripts
  - the role `stockroom_reader`: grants in migration 0006, the password from a script, never
    printed
  - a checksummed migration runner with a pure core
  - a throwaway local Postgres for the tests
  - generated sample data, with product and category codes
  - one migration per normal form, and "the most recent order wins" with a conflict log
  - the ten queries, `describe_schema` from the catalog, and `compare_designs`
  - masked error logs, the seed, the files kept and removed, and the pins
- `data-model.md`: the tables, keys, rules, the reader role, the migrations, and a Mermaid ER
  diagram.
- `contracts/mcp-tools.md` and `contracts/db-scripts.md`.
- `quickstart.md`.
- `plan.md`, with all seven constitution gates passing before and after the design.
- Three spec Assumptions amended (the category code, the test database, the Neon project). No
  requirement changed, and the checklist still passes.
- Skipped `update-agent-context.ps1`, as in earlier steps, because it would rewrite the
  bootcamp-owned `CLAUDE.md`.
- Saved a memory note on reaching Neon safely.

## Outcome

- ✅ Impact: step 05 is planned, and its Neon project and branches exist. The next step is
  `/sp.tasks`.
- 🧪 Tests: the spike only. No project code yet.
- 📁 Files: seven spec documents, and this record.
- 🔁 Next prompts: `/sp.tasks`, then `/sp.implement`. ADR suggested (Neon access and the test
  database).
- 🧠 Reflection: the CLI's `--no-secrets` and writing to files inside `$( )` let Claude do the
  Neon work while no password reached the chat.

## Evaluation notes (flywheel)

- Failure modes observed:
  - `neonctl projects list` hung with the DNS preload or without `--org-id`.
  - The first credentials check looked in the wrong folder (`~/.config/neon`, not `neonctl`).
- Graders run and results (PASS/FAIL): constitution gates G1 to G7 PASS; spec checklist PASS
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): run every CLI with no input and explicit IDs from the
  start.
