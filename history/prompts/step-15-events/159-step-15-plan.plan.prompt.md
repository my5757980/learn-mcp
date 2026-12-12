---
id: 159
title: Step 15 plan
stage: plan
date: 2026-12-11
surface: agent
model: claude-opus-5-5
feature: step-15-events
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-15", "plan", "mcp-events-extension", "transactional-outbox", "webhooks", "ssrf", "tenancy"]
links:
  spec: specs/step-15-events/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-15-events/plan.md
 - specs/step-15-events/research.md
 - specs/step-15-events/data-model.md
 - specs/step-15-events/quickstart.md
 - specs/step-15-events/contracts/events-extension.md
 - specs/step-15-events/contracts/event-delivery.md
 - specs/step-15-events/contracts/list-recent-events.md
 - specs/step-15-events/spec.md
 - specs/step-15-events/checklists/requirements.md
 - history/prompts/step-15-events/159-step-15-plan.plan.prompt.md
tests:
 - none (plan stage)
---

## Prompt

/sp.plan haaaa

(After the session was resumed, the learner also wrote "continue". After the report, the learner wrote
"short mayyy batooo", and got the same report in three lines.)

## Response snapshot

**Read for the plan**:

- The README, except its Practice questions (lines 118 to 218, never opened).
- The Events overview and SEP-3415, almost all of it word for word.
- The client matrix: blank for Claude, "Webhook" for ChatGPT, no date.
- Cloudflare's Workers limits (Context7).
- Step 14's code.
- Not read: the ext-events GitHub repo, which was refused.

**Decisions** (research R1 to R17):

- **Delivery**: poll and webhook; push is answered `Unsupported` (-32026), since a serverless server
  can't push.
- **The threshold**: the playbook's `monthly_revenue_target` (step 10), for the current UTC month only.
  Step 07's `sales_threshold` is a per-order line.
- **The outbox**:
  - `event_outbox` is written in the order's transaction.
  - Threshold events get a unique key per month and target.
  - A per-company counter (`event_sequences`) gives commit-ordered cursors that leak nothing.
- **Publishing**: right after commit, then an hourly relay (Neon compute cost), which also purges
  events past 30 days.
- **Subscriptions**: per person in `UserState`, as the README describes. Fan-out goes over current D1
  members, which is authority at run time. The threshold record stays in the outbox, because a Durable
  Object can't join the transaction.
- **Webhooks**:
  - Step 04's host rules, plus DNS over HTTPS checking that every address is globally routable.
  - No redirects; a 5-second timeout.
  - Standard Webhooks signatures and a handshake inside `events/subscribe`.
  - 5 tries over about 7.5 minutes, then the dead-letter queue sets the event aside.
  - The ledger in each person's object makes a duplicate message deliver nothing twice.
- **The fallback**: `list_recent_events`, which gives the next step (chart, report task, orders).

**Spec updated in six places**: FR-010, FR-011, FR-013, FR-015, FR-016 and FR-019, plus an edge case,
a key entity and the Assumptions. The checklist re-check passes.

**Skipped**: `setup-plan` and `update-agent-context` (house rules).

## Outcome

- ✅ Impact: step 15's plan and design artifacts are ready for /sp.tasks.
- 🧪 Tests: none (plan stage).
- 📁 Files: plan.md, research.md, data-model.md, quickstart.md and three contracts; spec.md and the
  checklist updated.
- 🔁 Next prompts: /sp.tasks, then /sp.implement.
- 🧠 Reflection: two README hints conflicted with the outbox rule (threshold state in a Durable Object,
  and an existing "threshold" setting with another meaning). The plan states both choices and why.

## Evaluation notes (flywheel)

- Failure modes observed: the extension's GitHub spec couldn't be fetched; the SEP was used instead,
  and this is recorded as a risk.
- Graders run and results (PASS/FAIL): the Constitution Check G1 to G7 PASS; the spec checklist re-check
  PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): confirm the SDK's header checks for custom methods with the
  first raw `events/poll` test.
