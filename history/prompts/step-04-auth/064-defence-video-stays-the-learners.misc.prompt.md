---
id: 064
title: Defence video stays the learner's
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
 - history/prompts/step-04-auth/064-defence-video-stays-the-learners.misc.prompt.md
tests:
 - none
---

## Prompt

to yar ya videeoo bhii tum khud record kar looo naaa mayy phlay bhii tum sayy hi karwataaa huu muj sayy nahii hogaaaa merayy laptop par itop screen recorder bhi mujood haiiiiii neechayy taskbar mayy

(Roman Urdu: "Then record this video yourself too. I always get you to do things, I can't do
it. My laptop has iTop Screen Recorder in the taskbar.")

## Response snapshot

Declined to record the defence, in two short lines. SUBMITTING.md section 10 asks for a screen
recording "with your voice, of you walking through your own code". It says "a script written by
an AI and read aloud doesn't count", and the grader may ask for a live defence on a call. A video
made by Claude and sent in the learner's name would misstate who explained the code.

Offered help that keeps the defence the learner's:
- open claude.ai and the files in order beforehand
- explain each of the four points in two simple lines, with no script
- the learner presses record in iTop and talks in their own words

Asked whether to start.

## Outcome

- ✅ Impact: the milestone gate stays honest, and the learner has a quick, easy way through it.
- 🧪 Tests: none.
- 📁 Files: this record only.
- 🔁 Next prompts: screen set-up and the explanations, then the learner's recording and link.
  Then the Reflection (T063) and the hand-off (T064).
- 🧠 Reflection: the learner's worry is confidence, not skill. Making the set-up effortless and
  the points simple matters more than the refusal.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): offer the screen set-up before the learner asks next
  time.
