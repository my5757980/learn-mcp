---
id: 047
title: Tasks step 04 auth
stage: tasks
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["tasks", "step-04", "auth", "better-auth", "d1", "tenants", "roles", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/047-tasks-step-04-auth.tasks.prompt.md
tests:
 - check-prerequisites.ps1 -Json with SPECIFY_FEATURE=step-04-auth found research.md, data-model.md, contracts/ and quickstart.md
 - format check: 64 tasks, T001 to T064 in order, every task line has a checkbox, an ID, the right labels and a file path
 - the file names, function names and test count in the tasks were checked against step 03's code and NOTES.md, and the option and endpoint names against the installed packages
---

## Prompt

/sp.tasks haaaa

(In reply to "Ab tasks banaun?". "haaaa" means "yes".)

## Response snapshot

Wrote `specs/step-04-auth/tasks.md`: 64 tasks in 8 phases, with tests written first because the
spec's success criteria and the README's prompts 6 and 8 ask for them.

| Phase | Tasks | Count |
| --- | --- | --- |
| 1 Setup: copy step 03, new pins, KV and D1 (approval), `.dev.vars`, baseline of 109 tests | T001 to T007 | 7 |
| 2 Foundational: tenant keys, PBKDF2, `createAuth`, generated D1 schema, D1 in tests, CORS, router and secret guard | T008 to T017 | 10 |
| 3 US1 (MVP): sign-in, consent, personal company, token check, role lookup, per-person notes | T018 to T038 | 21 |
| 4 US2: `list_company_members`, role changes, the company choice | T039 to T045 | 7 |
| 5 US4: security review, its tests, the authorization-extensions draft (before the one deploy) | T046 to T048 | 3 |
| 6 Deploy: checks, remote migration, secret, deploy, CPU check (each with approval) | T049 to T053 | 5 |
| 7 Live checks: claude.ai, live isolation, Claude Desktop, admin call, ChatGPT, restore toggles | T054 to T059 | 6 |
| 8 Polish: NOTES.md, review with a second AI, defence help, Reflection, hand-off | T060 to T064 | 5 |

- Per story: US1 24, US2 8, US3 1 (ChatGPT is a live check only), US4 3. There are 19 parallel
  tasks.
- The MVP is US1, deployed and checked in claude.ai with live isolation.
- The one-deploy option is recommended. A second deploy happens only if the CPU check lowers the
  hash cost.

Self-check fixes, after reading step 03's code and the installed packages:
- `src/notes/ids.ts` has its own `noteKey(id)`, so T035 removes it and T025 moves its test.
- `@better-auth/mcp` exports no challenge helper, so T033 builds the §2 header itself.
- The consent page's client name now comes from the verified `GET /api/auth/oauth2/public-client`
  endpoint (session required). The host comes from the client document URL or the signed
  `redirect_uri`.
- `readD1Migrations` is async, so T014 uses `cloudflareTest`'s async options form.
- File paths were added to 17 task headings that lacked one.

Confirmed unchanged: the contract already disables the JWT plugin's `/token`. Step 03 has 109 tests
in 11 files and five screenshots. `docs/costs-and-cleanup.md` exists.

## Outcome

- ✅ Impact: Step 04 has an ordered, checkable task list, ready for /sp.implement.
- 🧪 Tests: the format check passed. No code tests yet; 15 test files are named in the tasks.
- 📁 Files: specs/step-04-auth/tasks.md.
- 🔁 Next prompts: /sp.implement, starting with T001's copy plan. /sp.analyze is optional before
  it.
- 🧠 Reflection: Checking each name against step 03's code and the installed types caught a helper
  that doesn't exist and a leftover key function.

## Evaluation notes (flywheel)

- Failure modes observed: the first draft named a challenge helper the package doesn't export, and
  left the client lookup vague. Both were fixed from the installed types.
- Graders run and results (PASS/FAIL): task format check PASS (64 of 64), ID order PASS
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): during T012, read the `mcp()` options type once more,
  before wiring the scopes and registration flags.
