---
id: 065
title: Defence walkthrough set-up
stage: misc
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-04", "defence", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/065-defence-walkthrough-set-up.misc.prompt.md
tests:
 - none
---

## Prompt

haaaa likin maujayyy sab batoo record kia karnaa haiii haii bolnaa kiaaaa sab step by step batoooooo

(Roman Urdu: "Yes, but tell me everything: what to record and what to say, all step by step.")

## Response snapshot

- Opened VS Code on `step-04-auth/` with tabs in walkthrough order, each at its line:
  - `create-note.ts:13`, `index.ts:99`, `mcp-guard.ts:44`, `tenant.ts:47`, `store.ts:58`
  - `auth.ts:193`, `isolation.test.ts:70`, `page-routes.ts:343`
- Opened a new claude.ai chat in the default browser.
- Gave the steps in Roman Urdu:
  - start iTop: full screen, microphone on, REC
  - part 1, about a minute: two prompts in claude.ai, to list the notes and to ask who is in the
    company
  - part 2: `create_note` from its schema through the guard (token, then the role from D1) to the
    identity, the key and KV, then back to the result
  - part 3: the company chosen at consent and carried as `org_id`, the key prefix, and the
    isolation test
  - part 4: one change, the consent-page fix
  - finish: stop the recording, upload to YouTube as Unlisted, and send the link
- Each point gives what to show and a few keywords, never sentences to read, as SUBMITTING.md asks.

## Outcome

- ✅ Impact: the learner can record the defence with everything open and in order.
- 🧪 Tests: none.
- 📁 Files: tasks.md (T062 progress) and this record.
- 🔁 Next prompts: the learner's link, then the Reflection (T063) and the hand-off (T064).
- 🧠 Reflection: tab order and line numbers take away the "where do I click" worry, and keywords
  instead of sentences keep the words the learner's own.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): for later milestones, open the walkthrough tabs as
  soon as the review is done.
