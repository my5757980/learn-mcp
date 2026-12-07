---
id: 103
title: Follow the hackathon requirements
stage: green
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-07-multi-tenancy
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-07", "consent", "review", "polish", "hand-off"]
links:
  spec: specs/step-07-multi-tenancy/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-07-multi-tenancy/src/index.ts
 - step-07-multi-tenancy/src/auth/page-routes.ts
 - step-07-multi-tenancy/src/auth/pages.ts
 - step-07-multi-tenancy/src/auth/mcp-guard.ts
 - step-07-multi-tenancy/test/auth-flow.test.ts
 - step-07-multi-tenancy/test/choose-company.test.ts
 - step-07-multi-tenancy/test/helpers/oauth-flow.ts
 - step-07-multi-tenancy/TENANCY.md
 - step-07-multi-tenancy/NOTES.md
 - step-07-multi-tenancy/claude-saffron.png
 - step-07-multi-tenancy/chatgpt-saffron.png
 - specs/step-07-multi-tenancy/contracts/pages.md
 - specs/step-07-multi-tenancy/contracts/mcp-tools.md
 - specs/step-07-multi-tenancy/tasks.md
tests:
 - test/auth-flow.test.ts: 19 passed, with two new tests that failed first
 - test/choose-company.test.ts: 6 passed, with one new test that failed first
 - full suite, one file at a time: 42 files, 688 tests passed; typecheck clean
 - live after the redeploy: 401 on steps 04 to 07, a sign-in through the new consent form, list_orders
---

## Prompt

nahii aik to mujayy ya samj nahii ayii tum nayy kam kuee rokaa haiii or jo ya sawal pooch rahayyy hoooo 

Baad mein bas yeh bata dein: ChatGPT ka consent page har baar dikhe, ya jaisa hai waisa rahe?

jo hacathone requirement haii wo karooo jo best haii

(Followed, after two session restarts, by "continue", sent twice. The middle line quotes the
assistant's previous message.)

## Response snapshot

Explained in two lines why the work had stopped (the learner's own choice at 94% of the weekly
limit) and what the question meant. Then followed the requirement: the consent page shows on every
connection (FR-005), test first. Did Polish T089 to T097: the architecture checks, the secret scan,
the TENANCY.md check, round 1 by a second Claude agent (fixed: two tabs binding the wrong company),
round 2 by Codex with the learner's yes (fixed: prompt=none getting a code without the page), the
full suite (688 tests), the redeploy with the learner's yes and the live checks, two more
screenshots, the contracts' change notes, the checklist, and the Reflection from the learner's
choices. The learner commits, tags and pushes.

## Outcome

- Impact: step 07 is finished and live; all 97 tasks are done.
- Tests: 688 passed in 42 files; typecheck clean; the live checks passed.
- Files: see the list above.
- Next prompts: the learner commits, tags `step-07-done` and pushes in GitHub Desktop; then step 08.
- Reflection: when the learner says "do what the requirement says", the spec's FR is the answer;
  ask only where the requirement leaves a real choice.

## Evaluation notes (flywheel)

- Failure modes observed: a test run started while another was running, and both used the local
  test database; the run was repeated alone.
- Graders run and results (PASS/FAIL): typecheck PASS; full suite PASS (688/688); live checks PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
