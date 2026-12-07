---
id: 071
title: Bootcamp CCDV-F update
stage: general
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: none
labels: ["fde-hackathon", "bootcamp-update", "ccdv-f", "fork-sync"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/general/071-bootcamp-ccdv-f-update.general.prompt.md
tests:
 - none
---

## Prompt

📢 Build and Sell MCP Apps: The CCDV-F Bootcamp Part I has been updated

The bootcamp now prepares you for the CCDV-F 1.1 exam (Claude Certified Developer: Foundations) and its Connector part, while you build. Please sync your fork today.

What's new
✅ 10 practice questions at the end of every step, in the exam's style, with answers that name the exam domain and the book lesson to read. They are not graded.
✅ Three new exam steps after the capstone: Step 22 Know the Exam, Step 23 Revise Your Weak Domains (fault drills on your own server) and Step 24 Timed Practice and Booking, with two 70-question mock exams.
✅ An optional early check after step 10: sit the book's Connector sample exam to see where you stand.

What has NOT changed
🔹 Steps 1 to 21 are graded exactly as before.
🔹 Steps 22 to 24 are optional for the hackathon and not part of its judging.
🔹 The hackathon still closes Sunday, December 13, 11:59 PM PKT.

How to sync your fork (2 minutes)

Open your fork on github.com and click Sync fork, then Update branch.
In GitHub Desktop, click Fetch origin, then Pull origin.
If GitHub reports a conflict, you have probably edited a bootcamp file such as a step README. Keep the bootcamp's version, and move your own notes to that step's NOTES.md.

How to use the questions
* Answer each step's questions on your own, without AI and with your code closed. Write your answers in NOTES.md, then open the answers.
* Never paste a mock or sample exam question into an AI chat. It spoils the practice.
* The questions are new. If you think an answer key is wrong, check the book lesson it names and open an issue: https://github.com/panaversity/learn-mcp/issues. Finding a wrong key counts in your favour.

Learn by building, then prove you understand what you built. Good luck!

## Response snapshot

Confirmed the update in three short lines of Roman Urdu:
- Each step now ends with 10 practice questions, which aren't graded. Steps 22 to 24 are optional,
  and the deadline is still 13 Dec.
- The learner answers the questions alone, without AI. Claude won't answer them, and they never
  go into an AI chat.
- Asked whether Claude should sync the fork (merge the bootcamp's new version locally, with no
  push) before step 05's spec, so the spec reads the updated README.

A memory now records the no-AI rule for the questions, for later sessions.

## Outcome

- ✅ Impact: step 05 will start from the updated bootcamp, and the no-AI rule is kept.
- 🧪 Tests: none.
- 📁 Files: this record. The memory note is outside the repo.
- 🔁 Next prompts: the fork sync if the learner asks for it, then /sp.specify for step 05.
- 🧠 Reflection: syncing before the spec matters, because step 05's README now ends with practice
  questions that the spec must leave to the learner.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): check upstream for README changes before each new
  step's spec.
