---
id: 070
title: Hackathon update before step 05
stage: general
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: /sp.specify (interrupted)
labels: ["fde-hackathon", "planning"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/general/070-hackathon-update-before-step-05.general.prompt.md
tests:
 - none
---

## Prompt

achaaaa agayyy barnayy sayyy phlayy mayy tum koo aik update ayii hai wo batana chataaa hu is hacathone kayyy hawalayy sayyy mujayy confirm karoo phir agayyy barhayyy gayy ok

(Roman Urdu: "Before we go ahead, I want to tell you about an update on this hackathon. Confirm,
then we'll go ahead, OK." It interrupted /sp.specify for step 05 before anything was created.)

## Response snapshot

Confirmed in one line that the step 05 spec is paused and Claude is ready to hear the update. Nothing
for step 05 was created: no branch, no feature folder and no spec.

## Outcome

- ✅ Impact: step 05 waits until the hackathon update is known.
- 🧪 Tests: none.
- 📁 Files: this record only.
- 🔁 Next prompts: the learner's update, then step 05's spec, adjusted if the update needs it.
- 🧠 Reflection: stopping before the spec script ran means nothing needs undoing.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none.
