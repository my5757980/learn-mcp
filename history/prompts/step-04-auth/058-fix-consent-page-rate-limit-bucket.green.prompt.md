---
id: 058
title: Fix consent-page rate-limit bucket
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["implement", "step-04", "rate-limit", "consent-page", "deploy", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-04-auth/src/auth/page-routes.ts
 - step-04-auth/test/auth-flow.test.ts
 - history/prompts/step-04-auth/058-fix-consent-page-rate-limit-bucket.green.prompt.md
tests:
 - "counts the app-name lookup against the visitor's own address, never one shared bucket": failed before the fix, passes after it
 - npm test: 20 files, 202 tests, all pass
---

## Prompt

haaa theek karooo

(Roman Urdu: "Yes, fix it." It answered "Ise theek karke dobara deploy karun, ya notes mein likh
kar aage badhun?", which asked whether to fix the consent-page rate-limit issue found in the T058
tail and redeploy, or only write it in the notes and move on.)

## Response snapshot

- Cause: `registeredName()` in `page-routes.ts` called Better Auth's `/oauth2/public-client` with
  only the Cookie header. With no `cf-connecting-ip`, Better Auth keyed the rate limit
  `no-trusted-ip|/oauth2/public-client`, one bucket for every visitor, and logged its "could not
  determine a client IP" warning.
- Test first: a new consent-page test reads D1's `rateLimit` keys after the page loads. It expects
  `<visitor address>|/oauth2/public-client` and never the shared key. It failed before the change.
- Fix: the lookup now passes on `cf-connecting-ip` beside the Cookie, as `forward()` already did.
  The test passes, and so does the suite (20 files, 202 tests).
- Deployed with the learner's approval as version `cd6d47d5-6753-4a29-b4cf-858a3889fd30`. A
  read-only D1 query before the live check found only the old shared row, last used
  2026-12-04 18:13 UTC.

## Outcome

- ✅ Impact: the consent page's app-name lookup is now rate limited per visitor. One busy visitor
  can no longer turn the app's name into its bare web address for everyone.
- 🧪 Tests: the new test failed first, then passed. The full suite passes (202 of 202).
- 📁 Files: page-routes.ts (one header and a comment) and auth-flow.test.ts (one test).
- 🔁 Next prompts: verify the fix on the live server, record it, then Phase 8.
- 🧠 Reflection: a warning in the live tail found what the tests missed. The tests' browser sent
  `cf-connecting-ip`, but no test looked at the rate-limit key of the page's own internal call.

## Evaluation notes (flywheel)

- Failure modes observed: none in the fix itself.
- Graders run and results (PASS/FAIL): new test PASS; full suite PASS (202 of 202).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): when a page calls `auth.handler` itself, check which
  of the visitor's headers the inner request needs, and test the rate-limit key it produces.
