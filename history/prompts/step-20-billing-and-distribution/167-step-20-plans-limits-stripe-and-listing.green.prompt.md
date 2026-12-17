---
id: 167
title: Step 20 plans, limits, Stripe and listing
stage: green
date: 2026-12-17
surface: agent
model: claude-opus-5-5
feature: step-20-billing-and-distribution
branch: main
user: Muhammad Yaseen
command: continue
labels: ["step-20", "billing", "stripe", "usage-limits", "durable-objects", "url-elicitation", "webhook", "tenant-isolation", "distribution", "latency", "claude-ai", "chatgpt", "production"]
links:
  spec: specs/step-20-billing-and-distribution/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-20-billing-and-distribution/spec.md, plan.md (17 decisions), tasks.md
 - step-20-billing-and-distribution/ (copied from step 19 in 3a3749e, set up as learn-mcp-step-20, production only, in f270ed7)
 - step-20-billing-and-distribution/src/billing/ (credits, month, store, usage, usage-client, gate, cost-confirmation, words, links, stripe, checkout, webhook, upgrade-link, plans-page, plans-routes, run-time-plan; new)
 - step-20-billing-and-distribution/src/tools/get-my-plan.ts, src/tools/upgrade-plan.ts, src/introduction.ts, widgets/plan-usage/ (new)
 - step-20-billing-and-distribution/src/security/audit.ts, scopes.ts, src/server.ts, src/index.ts, the report and import tools, their stores, the queue consumer and the Workflow
 - step-20-billing-and-distribution/db/migrations/0021 and 0022 (plans, company plans, Checkout sessions, Stripe events, the narrow lookup)
 - step-20-billing-and-distribution/scripts/stripe-setup.ts, stripe-objects.ts, stripe-events.ts, stripe-sandbox.ts, private-file.ts, set-secrets.ts, isolation-live.ts
 - step-20-billing-and-distribution/cloudflare.config.ts, environments.ts (the new account's IDs; in 1.2.4 the US sign-in database and the Worker's region)
 - step-20-billing-and-distribution/test/billing/ and the updated tests (158 test files in all)
 - step-20-billing-and-distribution/ARCHITECTURE.md and scripts/check-architecture.sh (9 rules, changed on their own before the code)
 - step-20-billing-and-distribution/BILLING.md, DISTRIBUTION.md (new), CHANGELOG.md (1.2.0 to 1.2.4), RELEASE.md, OBSERVABILITY.md, TEST-PLAN.md (sections 1, 7 and 8 filled), NOTES.md, claude.png, chatgpt.png
 - .github/workflows/step-20-tests.yml (new)
 - history/prompts/step-20-billing-and-distribution/167-step-20-plans-limits-stripe-and-listing.green.prompt.md
tests:
 - On 1.2.0, locally, in batches: 148 test files, 2,585 tests passed and 1 failed (it needs the production resources' IDs; it passes since they exist)
 - BT-1 to BT-6: pass; with the code that stops each attack taken out, one at a time, each of them failed, as it should
 - CI (step-20-tests.yml: architecture check, typecheck, all tests, production build and dry run): success on 1.2.1 (5125771), 1.2.2 (12c33bf), 1.2.3 (4f3032e) and 1.2.4 (9677c79)
 - npm run isolation:production: 28 of 28 cross-tenant checks on 1.2.1, 1.2.2 and 1.2.4, five of them new in this step
 - npm run version:production: 20 of 20 answers from 1.2.4; the webhook answers 400 without a signature
 - Manual pass on production: claude.ai 10 of 10 plan prompts (two of them only in a chat that already uses Stockroom) and 9 of 9 checks; ChatGPT 8 of 8 and 7 of 7 that were run; whole upgrades paid with Stripe's test card in both
 - Scans for NUL bytes, invisible characters, emails, IDs and secrets before each commit
---

## Prompt

Verbatim, in order:

- "haaaaaa" (yes to starting step 20)
- Answers to the first questions: "Naya free account (Recommended)"; "Haan, delete karo (Recommended)" (two
  old Neon development branches); "Haan, sab karo (Recommended)" (Claude writes the code, sets up Cloudflare
  and Neon, deploys to production, runs the claude.ai and ChatGPT checks, then commits, tags and pushes to
  the fork); "Abhi nahi bana" (the Cloudflare account); "Nahi hai" (a Stripe account); "Main khud karunga"
  (closing Chrome)
- On 16 December, after two restarts: /model and /effort, then "continue", twice.
- "Haan, teeno band kar do (Recommended)" (Chrome, Edge and the ChatGPT app, once); "Step 20 pehle
  (Recommended)"
- "asan lafzoo mayy short mayyy batoo kia kia bol rahayyy hoooo"
- "nahii tum kooo kon sa walaa claudeflare account chiyaaa 1 wala 2 walaa 3 walaaaa ya ab 4th sab sayy new walaaaa"
- "nahii may tum koo 4th new account login kar detaa huu baaki sab tum khud kar lenaaaa ok"
- "browser to page to open kar kayyy doooo"
- "kar diaaaa check karoooo"
- "thoraa short may asan lafzoo mayy batoo"
- "kar dia"
- "continue" (after a restart)
- On 17 December, after another restart: /model and /effort, then "continue".
- "Main khud likhunga" (the email for Stripe's test account, then typed in their own window)
- "Workflows are not currently being run on this fork due to the scale of GitHub Actions usage. A repository
  maintainer can choose to re-enable these." (pasted from GitHub)
- "re enalabe press kar diaaaa mayyyyyyyyyyyy"
- "karoooo ab agayyy continue"
- After a power cut: /model and /effort, then "continue".
- Reflection answers: "Plan Stripe badalta hai"; "Claude connect nahi hota tha"; "Poora client app banana"

Pastes of terminal output aren't reproduced here.

## Response snapshot

- Copied step 19 into step 20 as its own Worker on a new Cloudflare account, with its own D1, KV, queues,
  Workflow, Neon branch and secrets. The learner ran the Hyperdrive and secret commands in their own terminal.
- Built three plans in Neon, a monthly counter in one Durable Object for each company, a gate in front of
  every tool call, `get_my_plan` with its screen, `upgrade_plan` through URL-mode elicitation, our own plans
  page, and Stripe Checkout and the customer portal in test mode. Only Stripe's signed event changes a plan.
- Wrote BILLING.md (what a credit costs, and why the plans cover it) and DISTRIBUTION.md (both directories'
  checklists, listing texts, drafts of the legal pages, and the 13 things still missing).
- Had 1.2.0 reviewed and fixed its nine faults in 1.2.1. Tested live in claude.ai and ChatGPT, with a limit
  reached and paid upgrades in both, and released what that showed: 1.2.2 (the server says whose plans these
  are), 1.2.3 (a finished upgrade says so) and 1.2.4.
- 1.2.4: Claude once couldn't finish connecting. The traces showed 24 sign-in database calls in a row from
  Virginia to Singapore, 10 seconds in all, which is when Claude gives up. Made a new D1 database in the
  eastern US, copied and compared every row, and placed the Worker there. Claude's token now takes 0.8 seconds.

## Outcome

- ✅ Impact: Stockroom can charge each company for what it uses, stop it at its limit, and upgrade it from the
  chat in Claude and ChatGPT, with no card in the chat and no way to pay for, or use up, another company's plan.
- 🧪 Tests: every test in CI on each release since 1.2.1, the six billing attacks, 28 of 28 live cross-tenant
  checks, and the manual pass in both clients.
- 📁 Files: the step 20 folder, its spec, the CI workflow, screenshots and NOTES.md.
- 🔁 Next prompts: the learner records the defence videos (steps 4, 8, 10, 15 and 18), adds step 18's GitHub
  secrets (T012), and submits the form by 17 January 2027, with a new Stripe test account just before it,
  because this one ends on 23 December 2026. Then step 21, the capstone.
- 🧠 Reflection: the live test in the real clients found five faults that no test had, and the worst of them,
  the slow connection, had been there since the step began.

## Evaluation notes (flywheel)

- Failure modes observed: in a new chat, claude.ai takes "the monthly limit" and "the Pro plan" for its own,
  and doesn't show its model the server's introduction; claude.ai closes a link question after one to two
  minutes; ChatGPT leaves the upgrade link out of its own words; a D1 database is created near its creator,
  not near its users; GitHub had paused the fork's workflows; a test account from Stripe lasts 7 days.
- Deviations: the Worker's `workers.dev` name was set with one API call, because `cf` has no command for it. A
  search over the step's files once showed five lines of the README's practice questions. The learner was told,
  and nothing was read further or used.
- Graders run and results (PASS/FAIL): billing attacks PASS; CI PASS on 1.2.1 to 1.2.4; live cross-tenant
  checks PASS (28 of 28, three times); manual pass PASS, with the two prompts above only in a running chat.
- ADR suggested in NOTES.md, not created: plans in Neon, usage in one Durable Object for each company, and
  plan changes only from Stripe's signed event.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): a third skill whose description says that Stockroom has plans of
  its own, then ask P04 and P07 again in a new chat in claude.ai.
