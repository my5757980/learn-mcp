---
id: 060
title: NOTES.md and end-of-step review
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["implement", "step-04", "notes", "review", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-04-auth/NOTES.md
 - step-04-auth/vitest.config.ts
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/060-notes-and-end-of-step-review.green.prompt.md
tests:
 - npm run typecheck: clean
 - npm test, first full run: 196 passed, 6 skipped (isolation.test.ts beforeAll passed the 10 s hook default)
 - npm test, after hookTimeout 30 s: 202 of 202 passed, 20 files
 - Secret scan of 86 files: no hits
---

## Prompt

haaaaa

(Roman Urdu: "Yes." It answered "Ab aakhri hissa shuru karun: notes ki final file, doosre AI ka
review, aur defence ki tayyari?", which asked whether to start Phase 8: NOTES.md, the second AI's
review and help with the defence.)

## Response snapshot

- T060: wrote `step-04-auth/NOTES.md`:
  - the live URL first, then the done-when answer with evidence
  - run, test and deploy commands
  - one section for each README prompt from FR-024, with the security review and the
    authorization-extensions drafts moved in
  - the live checks with dates, a screenshot table and the known limits
  - "Project defence" and "Reflection" left for the learner
- T061, first part:
  - The typecheck was clean. The first full test run timed out in `isolation.test.ts`'s setup
    hook at Vitest's 10 s default. `vitest.config.ts` now sets `hookTimeout: 30_000`, and the next
    full run passed 202 of 202.
  - A secret scan found nothing in 86 files.
  - A review zip (without `.dev.vars`, `node_modules/`, `.wrangler/` and the generated types),
    with a `REVIEW.md` asking for grades and findings, is in the scratchpad for ChatGPT on the web.
  - Claude's grades (9.5 in each area) and the checklist went into NOTES.md after the zip was
    made, so the reviewer doesn't see them.

## Outcome

- ✅ Impact: NOTES.md answers every README prompt, and the test suite no longer fails on a busy
  machine.
- 🧪 Tests: 202 of 202 pass. The secret scan is clean.
- 📁 Files: NOTES.md (new), vitest.config.ts (one setting and a comment), tasks.md.
- 🔁 Next prompts: the learner gives the zip to ChatGPT (or opens the folder in Codex) and pastes
  the review back. Then the defence help (T062), the Reflection (T063) and the hand-off (T064).
- 🧠 Reflection: running the full suite again during the review caught a timing failure that the
  earlier runs missed. The test config gave tests 20 s but left setup hooks at 10 s.

## Evaluation notes (flywheel)

- Failure modes observed: a setup hook that signs people in through the whole flow ran past
  Vitest's default hook limit under load.
- Graders run and results (PASS/FAIL): typecheck PASS; tests PASS (202 of 202) after the fix;
  secret scan PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): set `hookTimeout` beside `testTimeout` whenever setup
  hooks do real sign-ins.
