---
id: 085
title: What's next after step 05
stage: general
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: none (a question about what comes next)
labels: ["planning", "step-04", "step-06", "deadline", "fde-hackathon"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/general/085-whats-next-after-step-05.general.prompt.md
tests:
 - none
---

## Prompt

ab agayyyy aaaa contnuee hogaa short mayy batoo step o6 ya uch orrr

(Roman Urdu, typed fast: "ab aage kya continue hoga? Short mein batao: step 06 ya kuch aur?",
"What do we continue with now? Tell me briefly: step 06 or something else?")

## Response snapshot

A short Roman Urdu answer with one recommendation and one ask:
- Step 04 isn't finished. Its defence video is a pass-or-fail gate for the milestone, and its
  Reflection and the `step-04-done` tag are still open (T062 to T064). The video is the learner's
  own recording, and the tag waits for its link in NOTES.md.
- Recommended order: step 04's Reflection now (a few minutes, from options as before), then
  step 06. The learner records the step 04 video any time before 13 Dec, and the tag follows it.
- Asked one thing: do step 04's Reflection first, then step 06?

## Outcome

- Impact: a plan for the 8 days left before the deadline. No file changed.
- Tests: none.
- Files: this record.
- Next prompts: step 04's Reflection options (T063), or step 06's spec if the learner prefers.
- Reflection: close the small open items of a finished step before starting a big new one.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): none.
