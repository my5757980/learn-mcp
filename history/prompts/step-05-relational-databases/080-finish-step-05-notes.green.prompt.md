---
id: 080
title: Finish step 05 notes
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.implement (in progress)
labels: ["step-05", "implement", "notes", "known-limits", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-05-relational-databases/NOTES.md
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/080-finish-step-05-notes.green.prompt.md
tests:
 - none run for this part (the review in record 081 ran them)
---

## Prompt

haaaaaaa

(Roman Urdu: "yes". It answered "Ab aakhri hissa shuru karun: NOTES, review aur Reflection?",
"Shall I start the last part: NOTES, the review and the Reflection?", which starts tasks T065 to
T069 of the /sp.implement run.)

## Response snapshot

Task T065, finishing `step-05-relational-databases/NOTES.md`:
- Memory was low (about 600 MB free of 4 GB), so Claude closed the Claude Desktop app it had
  opened for the live check, and the test browser. It left the learner's own processes alone.
- **The top**: the step's done-when statement from the spec, and an answer with evidence: the live
  401, the three clients, the four main test files, the fresh branch, steps 01 to 04, and the
  secret scan. Then a summary paragraph.
- **Run**: the local setup, with `.dev.vars` (secret and local origin), the D1 migrations, `.env`
  written by `neonctl` without printing, `db:migrate`, `db:reader`, the MCP Inspector, the company
  ID query and `db:seed`.
- **Test**: PostgreSQL 16 or later, `PG_BIN`, `TEST_PG_PORT`, the throwaway cluster, and the D1
  tests.
- **Known limits**: no row-level security yet, SC-009 missed from Singapore, Neon waking up, D1 in
  APAC (with `wrangler d1 create --location` checked in Cloudflare's docs), CPU, the reader
  password's rotation, the branch limit, the made-up data, ChatGPT's made-up details, and step 04's
  sign-in limits.
- **Credits**, an empty optional **Practice questions** heading, and the **Reflection** placeholder.
- Two gendered pronouns for a made-up customer were reworded, and one line was rewrapped. A note
  that Wrangler doesn't load `.env` while `.dev.vars` exists was added, from Cloudflare's docs.

## Outcome

- Impact: NOTES.md now covers every item of FR-030 except the review, which record 081 adds.
- Tests: none in this part.
- Files: NOTES.md and tasks.md (T065 marked done).
- Next prompts: the end-of-step review (T066) and the checklist (T067).
- Reflection: write the known limits from measurements already in the notes, so each one has its
  evidence beside it.

## Evaluation notes (flywheel)

- Failure modes observed: a command mixed a Python heredoc with a Node fallback. It worked, but
  only because Python wasn't found.
- Graders run and results (PASS/FAIL): none.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): use one interpreter per command.
