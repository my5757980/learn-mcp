---
id: 155
title: Hackathon form answers
stage: general
date: 2026-12-10
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: none (questions asked during /sp.implement for step 14)
labels: ["explainer", "project-description", "championship-form", "stockroom"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/general/155-hackathon-form-answers.general.prompt.md
tests:
 - none (questions and answers only; no code changed)
---

## Prompt

The learner paused /sp.implement for step 14 and asked these, one message at a time:

1. claudee mujay aik cheez batoo phlay phir mayy gohead doo ga phir kaam continue karna ok mujay ya bato jo hum ya bana rahayy haii ya real bussiness logo ki problam solve karayy gaa is ka kia name haii short may batoo asan lafzoo may poora

2. achaa is prorayy project bussiness ka name stockroom haii

3. achaaa mujayy aik cheez or batooo is pooray project jo haiii short description mayy batoo kon sa masla hal karay ga kia hal karay ga kasay hal karay gaaaa short description doo poori professional english mayy

4. What makes your AI agent idea different from existing solutions?

ab is project kay related mujay ya jawab batoo

5. Who would benefit most from your AI agent?
Individuals
Businesses
Government
Communities
Nonprofits
Combination
Still exploring

6. How are you planning to build your AI agent?
No-code
Coding
Technical team
External support
Not sure yet

7. How do you imagine your AI agent creating value in the future?

8. Which award category would you like to apply for?
Best Societal AI Agent
Best Personal AI Agent
Best Business AI Agent
Best Youth AI Agent – Top Youth-Led Venture
Not sure yet
Which award category would you like to apply for?
Required
Why should you join the Create AI Agents Championship?

9. Are you a Create Apps Championship Alumni?
Yes, I am
No
Are you a Create Apps Championship Alumni?
Required
How did you hear about the Create AI Agents Championship?
Word of mouth
Social Media
Create Apps Alumni
Emirati Training Academy Alumni
Online Ad
Expand North Star
Information Session (School/University/Entity)
Email
Other

10. Would you like to be added to the Create AI Agent Championship WhatsApp Channel?
Yes
No

11. chalooo ab continueee karoooo kaam

## Response snapshot

- The project: Stockroom's Sales Assistant, a multi-tenant MCP server; Stockroom is the bootcamp's
  fictional client (a startup selling AI back-office software to small distributors and retailers);
  step 14 is "Tasks" with the `generate_sales_report` tool. The problem and the technology are real,
  the client is not.
- A short professional description (problem, what it does, how it works, result), and answers for
  the championship form: what makes it different (inside Claude and ChatGPT through open MCP; tenant
  isolation proven by tests; no raw SQL from the AI; permissions re-checked before each important
  action; long reports as trackable, cancellable tasks; cited answers and in-chat screens), who
  benefits (Businesses), how it is built (Coding), future value, the category (Best Business AI
  Agent) and why to join.
- Personal questions (alumni, how they heard, the WhatsApp channel) were left to the learner, with
  guidance only; nothing was guessed. Message 11 resumed /sp.implement.

## Outcome

- ✅ Impact: the learner has accurate, honest wording for the form; no overclaiming (the client is
  fictional, and only built features are described).
- 🧪 Tests: none run for these answers.
- 📁 Files: this record only.
- 🔁 Next prompts: continue /sp.implement for step 14 (User Story 1).
- 🧠 Reflection: answers about the learner themselves stay theirs; product claims stay within what
  the steps have built (step 14 and earlier).

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): none.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): none.
