---
id: 083
title: Hand-off again in Roman Urdu
stage: misc
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: none (a reply to the hand-off message)
labels: ["step-05", "hand-off", "roman-urdu", "reply-language"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/step-05-relational-databases/083-hand-off-again-in-roman-urdu.misc.prompt.md
tests:
 - none
---

## Prompt

roman englsh mayyy batoo aaaaa bol rahayyy hooo

(Roman Urdu: "Tell me in Roman script. What are you saying?" Claude's hand-off message had come
out in English.)

## Response snapshot

Apologized for writing in English, then said the same thing again in short Roman Urdu: step 05's
work is complete, all 243 tests pass, the new version runs live, and the Reflection is in
NOTES.md. All that is left is to commit in GitHub Desktop (with the suggested message
`step-05: add Neon sales database, 1NF to 3NF`), add the `step-05-done` tag and push. It asked one
thing: will the learner do it, or should Claude?

## Outcome

- Impact: the hand-off is now readable to the learner. No file in the step changed.
- Tests: none.
- Files: this record. The saved note on reply language now says to answer in Roman Urdu even
  after a stretch of English work.
- Next prompts: the learner's choice about the commit, tag and push (T069).
- Reflection: when the files being written are in English, the reply to the learner still has to
  switch back to Roman Urdu.

## Evaluation notes (flywheel)

- Failure modes observed: the end-of-step reply was written in English, against the learner's
  standing preference for Roman Urdu.
- Graders run and results (PASS/FAIL): none.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): before sending a message to the learner, check that it
  is in Roman Urdu.
