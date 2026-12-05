---
id: 067
title: Defence practice one step at a time
stage: misc
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-04", "defence", "practice", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/step-04-auth/067-defence-practice-one-step-at-a-time.misc.prompt.md
tests:
 - none
---

## Prompt

yarrr mujayyy ab bhii samj nahiii ayaiiiii kiaaa karuuu

(Roman Urdu: "I still don't understand. What do I do?")

## Response snapshot

Changed the approach: no more full lists. The defence is now practised one small step at a time,
with nothing recorded yet. Each message gives one action, and the learner says what happened before
the next one. The first step: paste "Use Stockroom step 04 to list my notes" into the open
claude.ai chat, press Enter, and say what came back. Once each step is clear, the real recording
repeats the same steps with REC on.

## Outcome

- ✅ Impact: one action at a time, with no reading load.
- 🧪 Tests: none.
- 📁 Files: this record only.
- 🔁 Next prompts: the learner's result from step 1, then the code tabs one at a time, then the
  recording.
- 🧠 Reflection: two full walkthroughs in a row didn't land. One action per message, checked
  before the next, fits this learner better than any amount of simplifying a long list.

## Evaluation notes (flywheel)

- Failure modes observed: long step lists, even in simple words, overwhelmed the learner.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): one step per message
- Next experiment (smallest change to try): start with a single action whenever the learner says
  they are lost.
