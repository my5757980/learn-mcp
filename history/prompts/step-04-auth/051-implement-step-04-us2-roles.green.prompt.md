---
id: 051
title: Implement step 04 US2 roles
stage: green
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["implement", "step-04", "roles", "organization", "list-company-members", "choose-company", "inspector", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-04-auth/test/helpers/seed.ts
 - step-04-auth/test/roles.test.ts
 - step-04-auth/test/choose-company.test.ts
 - step-04-auth/test/contract.test.ts
 - step-04-auth/src/auth/companies.ts
 - step-04-auth/src/tools/list-company-members.ts
 - step-04-auth/src/server.ts
 - step-04-auth/src/auth/pages.ts
 - step-04-auth/src/auth/page-routes.ts
 - specs/step-04-auth/contracts/http-and-mcp.md
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/051-implement-step-04-us2-roles.green.prompt.md
tests:
 - red run: roles.test.ts 8 of 10 failed (tool not found), choose-company.test.ts 5 of 5 failed (page 404)
 - npm run typecheck: exit 0
 - npm test: 19 files, 196 of 196 tests pass
 - local Inspector 2.17.0 check: admin A lists one member (herself, admin); as a member of a second company, the company page, consent, the refusal and the empty notes list all behaved as specified
---

## Prompt

haaaaa

(In reply to "Agla hissa shuru karun?", about Phase 4: roles and the admin tool. "haaaaa" means
"yes".)

## Response snapshot

Built Phase 4 (US2, T039 to T045), tests first:

- **Seed helpers:** `createCompany`, `setRole`, an optional join date on `addMembership`, and
  `seedMembers` (many people in one batch with fixed join dates).
- **Tests:**
  - `roles.test.ts` (10): an exact member list in join order, paging 55 as 50 and 5, bad cursors,
    the member refusal, promotion and demotion on the next call, removal giving 403 on every
    request kind, the owner row, and the tool's contract.
  - `choose-company.test.ts` (5): escaped names, a token per chosen company with separate notes,
    a company not in the list refused, the Origin check, and the no-company page.
- **Code:**
  - `listMembers` and `companyName` in the companies module.
  - The `list_company_members` tool, for admins only. Its text summary lists every person, and it
    answers a D1 failure with a fixed message.
  - The company page (radio buttons, none chosen in advance) and its POST: membership check, then
    `set-active`, then `continue`, carrying any new cookies.
- **Contract:** §5 and §6 updated with these details.
- **Results:** 196 of 196 tests pass, and the typecheck is clean. In the Inspector:
  - Admin A saw `1 member in "Rep A's company".`
  - Added locally to a second company as a member, A got the company page in a real browser, a
    consent page naming that company, the member refusal, and an empty notes list.
- **Clean-up:** the local test company was removed and every process stopped. The Inspector token
  went through the local helper this time, so it never appeared in a tool call.

## Outcome

- ✅ Impact: User Story 2 works locally. Admins see their company's people, members are refused,
  role changes count from the next call, and a person in two companies chooses one per connection.
- 🧪 Tests: 196/196 pass, typecheck clean, local Inspector check passed.
- 📁 Files: the seed helpers, 2 new test files, the companies module, the new tool, the pages,
  the page routes, the contract and tasks.md.
- 🔁 Next prompts: Phase 5 (US4, the security review: 3 tasks), then the deploy with approval.
- 🧠 Reflection: The US1 guard already covered the removal and owner cases, so those two tests
  were green before any US2 code. That is expected: they guard behaviour that already existed.

## Evaluation notes (flywheel)

- Failure modes observed: one test expected an apostrophe that the page escapes as `&#39;`, and the
  old contract test pinned exactly four tools. Both were test-side, and both were fixed.
- Graders run and results (PASS/FAIL): red run PASS (failed for the right reasons); typecheck
  PASS; npm test PASS (196/196); local Inspector check PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): check every new form in a real browser before marking
  its task done, since only a browser applies its own Origin and Referrer rules.
