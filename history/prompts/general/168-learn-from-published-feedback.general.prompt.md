---
id: 168
title: Learn from the published feedback
stage: general
date: 2026-12-17
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: none (a request between step 20 and step 21)
labels: ["hackathon", "feedback", "self-review", "gaps"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/general/168-learn-from-published-feedback.general.prompt.md
 - step-17-testing-and-observability/NOTES.md, evals/manual-pass.md
 - step-18-deploy-and-test/NOTES.md, TEST-PLAN.md, test/events/extension.test.ts
 - step-19-generative-ui-dashboard/NOTES.md, TEST-PLAN.md
 - step-20-billing-and-distribution/NOTES.md, TEST-PLAN.md
tests:
 - "`npm ci --dry-run --ignore-scripts` in steps 01 to 07, from a copy of each lockfile: all seven pass"
 - "Step 18's workflow on GitHub, run 50019263634 (commit e789ecb, on a temporary branch): every test passes and both builds succeed. Its deploy jobs run only on main, so nothing was deployed"
---

## Prompt

Eight messages, one after the other. The name of a private chat is left out here.

1. https://whatsapp.com/channel/0029VaDnTxfGzzKYD3150808 — achaa claudee ab bat sunooo merii ya hamaraaa whatasapp grop haiii is mayy full updatee haiii jab savyy ya hacatjhhone shoruu huu link jis jis nayy jama kia submit kiiaa agayy kia update huu or kitnaa jinoo nayy kia un kayy number un kayy jo jo score minus huayyy taaky tum dekho parhoo hum wo galti naaaaa karayy sull deeplyy sacn karooo sab likin haaa llikin sirf wo wo jo jo is hacathone sayy related haiii shuruu say end tak jo abhii is kii akharii post haii taakay tumhayy bhii clear hoo or mujayy bhii shuru karooooo

2. achaa claude bat sunooo merii group chorooo maynayy aik chat open ki huiii haiii [a private chat] kayy name sayy open haiii or tum koo jahaa sayy full deeplyy readr karnaa haii sab kuch link wahii sayy open haiii to start karoo aur full readmore click kar kayy parnaaa ok shuru karoooo

3. continue

4. nahiii bat sunoooo group ki taraf mat janaaa jo chat batii thiiii wahiiii sayyy woo poorii parhooo ok

5. or haaaaaa 3 dec sayyyy haiiiii shuruuuuuu end taak

6. thoraaaa short mayyyyyy or asan lafzoooo mayyyyy batooooooo

7. haaaaaaaa (the yes to: say the truth about "by hand" in the notes of steps 17 to 20, fix step 18's
   failing test, and commit and push both with this record)

8. tooo abhiii chaloo na continuee karoo jaldie karooooo

## Response snapshot

Read the hackathon posts that the learner had saved in that chat, from 3 December to the newest, with
every "Read more" opened, and the public channel they come from. The learner scanned the QR code both
times. Afterwards WhatsApp was logged out, its browser folder deleted, and nothing from the chat kept
except two public feedback letters.

Then compared this fork with the reasons the AI Examination Board gave for taking marks from others.

**In order here:** each step has its own resources (148 IDs and names in the configs, none used by two
steps), `claude.png` and `chatgpt.png` in all 20 steps, no secret file ever committed, `npm ci` passes
from a clean copy, tags never moved, the cross-tenant suite grows from 16 to 48 cases, and all 20
servers answer.

**Fixed the same day, after the learner's yes:**

1. The notes and test plans of steps 17 to 20 called the checks in Claude and ChatGPT "by hand". Claude
   Code typed the prompts, in the learner's signed-in browser (steps 02 and 03 said so from the start).
   This was Claude's mistake in writing the notes, and the notes now say who typed.
2. Step 18's `test/events/extension.test.ts` expected version 1.0.0, and the server is 1.0.1. It now reads
   `SERVER_VERSION`.

The tags weren't moved, so the code at `step-17-done` to `step-20-done` still has the old lines.

**Still open here:**

1. The defence videos for steps 04, 08, 10, 15 and 18, and with the first one the tag `step-04-done`.
2. The notes and Reflections are worded by Claude. The Board wants the learner's own words.
3. The learner hasn't asked the test prompts themself. A pass by their own hand would be stronger evidence.
4. The automatic evals have never run, because they need Claude API credits.
5. Claude Desktop wasn't tried separately in steps 10, 18, 19 and 20.

## Outcome

- ✅ Impact: the learner knows what cost others their marks, and which of it applies to this fork.
- 🧪 Tests: step 18's whole suite passes on GitHub (run 50019263634). It had failed on two assertions.
- 📁 Files: eight pages of notes, one test and this record.
- 🔁 Next prompts: step 21, and for the learner the videos and the notes in their own words.
- 🧠 Reflection: a check is worth only what its record says truthfully, including who did it.

## Evaluation notes (flywheel)

- Failure modes observed: Claude went from the first post to the public channel, although the learner
  had named the chat, so they had to interrupt twice. Two letters were only in the chat.
- Graders run and results (PASS/FAIL): a search for "by hand" in the notes of steps 17 to 20 finds only the
  sentences that explain the correction: PASS.
- Next experiment (smallest change to try): write who typed each prompt beside every result table.
