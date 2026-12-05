---
id: 066
title: Defence steps in simpler words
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
 - history/prompts/step-04-auth/066-defence-steps-in-simpler-words.misc.prompt.md
tests:
 - none
---

## Prompt

mujayyy bilkul samj nahiii ayaiiiii kahaaa kiaa karnaa haiii kaha bolna haii ya nahii kia dekhinaaanaa haiiii or asan lafzoo mayy sab batoo mujayyyyy

(Roman Urdu: "I didn't understand at all: where to do what, where to speak or not, what to show.
Tell me everything in easier words.")

## Response snapshot

Rewrote the defence steps in plain Roman Urdu:
- what the video is: the screen and the learner's voice together, like showing a friend, up to
  5 minutes
- how to start iTop
- four parts. Each gives one action ("Karein") and the idea to talk about ("Batayein"), with tab
  names instead of line numbers.
- one picture for the whole walkthrough: an office with a guard at the gate (the token check), a
  pass with the company and person written on it (the token), and named lockers (the note keys)
- how to stop the recording, upload as Unlisted and send the link

There are still no sentences to read. The one ask: practise once by explaining in chat first.

## Outcome

- ✅ Impact: the steps match the learner's level, and the idea behind each part is clear enough
  to say in their own words.
- 🧪 Tests: none.
- 📁 Files: this record only.
- 🔁 Next prompts: a practice explanation in chat, then the recording and its link.
- 🧠 Reflection: jargon (token, D1, KV, schema) blocked understanding. A picture from daily life
  gives the learner words of their own, which the defence needs anyway.

## Evaluation notes (flywheel)

- Failure modes observed: the previous steps were too technical and too dense for the learner.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): explain a picture from daily life first, then the
  file names.
