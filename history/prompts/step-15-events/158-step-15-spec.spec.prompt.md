---
id: 158
title: Step 15 spec
stage: spec
date: 2026-12-11
surface: agent
model: claude-opus-5-5
feature: step-15-events
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-15", "spec", "mcp-events-extension", "transactional-outbox", "queues", "tenancy"]
links:
  spec: specs/step-15-events/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-15-events/spec.md
 - specs/step-15-events/checklists/requirements.md
 - history/prompts/step-15-events/158-step-15-spec.spec.prompt.md
tests:
 - none (spec stage)
---

## Prompt

haaa shuru karoooo

(The learner's yes to starting step 15 after "Agla kaam step 15 hai". Claude then ran /sp.specify with this description: "Step 15 of the learn-mcp bootcamp: Events (step-15-events/, feature dir specs/step-15-events/, built from a copy of step-14-tasks). Stockroom's ask: managers want to hear when something happens (a new order, a monthly sales target crossed) instead of asking every hour, through the MCP Events extension (io.modelcontextprotocol/events, Beta, delivery by poll, push or webhook). Two events: order.created (order ID, total, customer name; never full personal data) and sales.threshold_reached (month, total, threshold; a configurable monthly threshold per company). Clients subscribe per company; subscriptions and the last threshold sent live in Durable Object state (per user in UserState, or one object per company: decide and explain in NOTES.md). Each event is written to an outbox table in the same transaction as the change that caused it (transactional outbox), then published through a Queue so a slow client never blocks create_order, a failed send after commit never loses an event, and a rolled-back order never sends one. Every event carries the tenant envelope and a unique ID, so a duplicate delivery is ignored; events reach only subscribers in the same company. Webhook URLs, if used, are checked by the server: https only, no private or local hosts, no redirects followed. A list_recent_events tool returns the same events for clients without the extension (as of the client matrix, Claude lists no Events support and ChatGPT webhook only). Show how an event can lead the model to start a report task or show a widget. Tests: one company never receives another company's events or subscriptions, and a duplicate delivery is ignored. Deployed as learn-mcp-step-15 with its own resources; live checks in claude.ai and ChatGPT with screenshots, or a support note where the extension isn't supported. Never read or answer the README's practice questions.")

## Response snapshot

- Read step 15's README except its Practice questions (lines 118 to 218, never opened).
- Skipped `create-new-feature.ps1`, because it runs `git checkout -b`. Made `specs/step-15-events/` by
  hand, on main, as for steps 13 and 14.
- spec.md has eight user stories:
  - P1: hearing about a new order; hearing when the month reaches the target; never lost, never
    invented, never slowing an order (the outbox); duplicates do no harm; events stay inside their
    company.
  - P2: the `list_recent_events` fallback; an event leads to a report task or a screen.
  - P3: live in Claude and ChatGPT.
- It also has 13 edge cases, FR-001 to FR-029, five key entities, SC-001 to SC-008, and the
  assumptions, dependencies and out-of-scope items.
- Defaults taken without asking, listed under Assumptions:
  - members subscribe and read, and only an admin sets the target, which starts unset;
  - person-placed orders (`create_order` and drafts) raise `order.created`, while bulk imports raise
    only the threshold event;
  - one threshold event per company, month and target;
  - events are kept 30 days, with 5 delivery tries.
- Left to the plan, as the README asks: the delivery modes, and where subscriptions live.
- checklists/requirements.md: every item passed in one pass.

## Outcome

- ✅ Impact: step 15's spec is ready for /sp.plan.
- 🧪 Tests: none (spec stage).
- 📁 Files: spec.md and its quality checklist.
- 🔁 Next prompts: /sp.plan (read the Events extension docs and the client matrix first), then /sp.tasks and /sp.implement.
- 🧠 Reflection: the README leaves two real design choices to the plan; the spec names them instead of guessing.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): the spec quality checklist PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): read the extension's docs before the spec next time, so the delivery requirements can be firmer.
