---
id: 061
title: Short review ask
stage: misc
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-04", "review", "short-reply", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/step-04-auth/061-short-review-ask.misc.prompt.md
tests:
 - none
---

## Prompt

short mayyy batooooo

(Roman Urdu: "Tell me in short." It asked for a shorter version of the previous reply about the
finished NOTES.md and the second AI's review.)

## Response snapshot

Two lines in Roman Urdu: the notes are ready and the tests pass. The one ask: upload the review zip
to ChatGPT, type "Review this zip as REVIEW.md asks.", and paste the answer back. The zip's full
path followed.

## Outcome

- ✅ Impact: the learner has one clear next action.
- 🧪 Tests: none run for this prompt.
- 📁 Files: this record only.
- 🔁 Next prompts: the second AI's review pasted back, then T062 to T064.
- 🧠 Reflection: even a status line with three facts was too long. Keep to the result and the ask.

## Evaluation notes (flywheel)

- Failure modes observed: the previous reply was longer than the learner wanted.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): lead with the ask, in one line.
