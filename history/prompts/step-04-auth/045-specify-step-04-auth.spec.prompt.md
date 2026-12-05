---
id: 045
title: Specify step 04 auth
stage: spec
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["spec", "step-04", "auth", "tenants", "roles", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/spec.md
 - specs/step-04-auth/checklists/requirements.md
 - history/prompts/step-04-auth/045-specify-step-04-auth.spec.prompt.md
tests:
 - check-prerequisites.ps1 -Json -PathsOnly with SPECIFY_FEATURE=step-04-auth resolves specs/step-04-auth on main
 - grep finds no [NEEDS CLARIFICATION] markers or template placeholders in spec.md
---

## Prompt

haaa shuruu arooo

(In reply to "Ab step 04 shuru karein?". Taken as starting step 04, so /sp.specify ran with this input:)

Step 04 of the learn-mcp bootcamp: step-04-auth (adding authorization with Better Auth and D1, with companies (tenants) and roles through the organization plugin), as described in learn-mcp/step-04-auth/README.md, building on step 03's live notes server for the client Stockroom.

(The turn was cut off twice, after the learner ran /model and /effort. Each time the learner sent:)

continue

## Response snapshot

Setup:
- Read step-04-auth/README.md as the source, with the constitution (Principles III and VI, the
  hackathon rules) and SUBMITTING.md sections 9 and 10 (grading and the project defence).
- Read step 03's code: the list-changed hint reaches every listener of the handler in a running
  copy, which after sign-in would include other people and companies.
- As in steps 01 to 03, did not run create-new-feature.ps1, because it runs git checkout -b.
  Created specs/step-04-auth/ by hand. check-prerequisites resolves it on main with
  SPECIFY_FEATURE=step-04-auth.
- Asked no question. Each open choice has a default in Assumptions, which the learner can change.

Spec contents:
- Four user stories:
  - P1: sign in from Claude and use only your own notes (the unauthorized answer, discovery,
    sign-in or account creation, consent, a personal company at first sign-in, notes per person)
  - P2: companies and roles (`list_company_members` for admins only, the company chosen at
    connect, the role re-checked on every request)
  - P3: the same sign-in in ChatGPT, tested on the deployed server
  - P4: a security review, plus the NOTES.md write-up on MCP's authorization extensions and
    Enterprise-Managed Authorization
- FR-001 to FR-025:
  - every `/mcp` request needs a valid token for this server; discovery at the standard addresses
  - client ID metadata documents preferred, dynamic registration only as the fallback
  - email-and-password sign-in on the server's own page; a consent page with the app's name, its
    web address and the company
  - exact return addresses; exactly one personal company at first sign-in
  - the person and company only from the verified token; membership and role looked up on every
    request; no tool input names a company or user; roles `member` and `admin`
  - keys `org:<orgId>:user:<userId>:note:<noteId>`; each person sees only their own notes on every
    path, and another person's note ID looks unknown
  - the list-changed hint never reaches another person or company, or it is dropped
  - the admin-only tool, 50 members per call, with a forbidden error naming both roles
  - secrets fail closed; no cross-site form posts; the redirect rules for a hand-written client
    document fetcher; sign-in attempts limited (SHOULD)
  - its own Worker, notes storage and sign-in database; steps 01 to 03 stay live
  - claude.ai and ChatGPT sign-in, a Desktop check, the screenshots, the NOTES.md explanations, the
    defence link and the Reflection
- SC-001 to SC-010:
  - 6 of 6 bad tokens refused
  - 0 successes in cross-person attempts, with two companies and three people
  - 3 of 3 role changes take effect on the next call
  - one personal company on the first sign-in, none on the second
  - 100% of keys carry company and person
  - under 3 minutes from adding the connector to the first tool result
  - step 03's tests still pass
  - 0 of 3 unregistered return addresses get a result
  - steps 01 to 03 still live
  - a complete tagged folder
- Defaults in Assumptions:
  - email and password, with no email verification (a known limit)
  - optional single sign-on not built
  - no invitations
  - library token lifetimes
  - test accounts with made-up email addresses
  - the defence recorded by the learner, with Claude explaining the code but writing no script
- The quality checklist passed on iteration 2. Iteration 1 fixed SC-001, which tested five of
  FR-001's six bad-token kinds, and FR-005, whose consent page lacked the app's web address.

## Outcome

- ✅ Impact: Step 04's spec and its quality checklist are ready for /sp.plan.
- 🧪 Tests: the prerequisites check and the placeholder grep, below.
- 📁 Files: spec.md, checklists/requirements.md and this record.
- 🔁 Next prompts: /sp.plan for step 04.
- 🧠 Reflection: Step 03's list-changed hint was safe for one shared notebook, but would leak
  activity across companies once people sign in, so the spec now limits it.

## Evaluation notes (flywheel)

- Failure modes observed: two turns ended early after /model and /effort, so the work resumed on
  "continue".
- Graders run and results (PASS/FAIL): quality checklist PASS (iteration 2)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): send a short status line before long reading, so a cut
  turn still tells the learner where the work stands.
