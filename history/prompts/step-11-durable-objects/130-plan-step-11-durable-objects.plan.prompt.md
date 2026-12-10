---
id: 130
title: Plan step 11 durable objects
stage: plan
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-11-durable-objects
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-11", "durable-objects", "plan", "rate-limit", "alarms", "tenant-isolation"]
links:
  spec: specs/step-11-durable-objects/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-11-durable-objects/plan.md
 - specs/step-11-durable-objects/research.md
 - specs/step-11-durable-objects/data-model.md
 - specs/step-11-durable-objects/contracts/mcp-tools.md
 - specs/step-11-durable-objects/contracts/user-state.md
 - specs/step-11-durable-objects/quickstart.md
tests:
 - none (planning); the account checks counted Hyperdrive configurations, D1 databases and Neon branches by name only
---

## Prompt

haaaa

(The learner's yes to starting step 11, which covers the whole SDD chain. After a session restart the
learner wrote "continue". Claude ran /sp.plan with this input: "Plan step 11
(specs/step-11-durable-objects/spec.md), from the learner's "haaaa" to start step 11. Check the
Cloudflare Durable Objects, alarms and Vitest plugin docs first; keep the stack in AGENTS.md
(createMcpHandler, no McpAgent).")

## Response snapshot

- **Docs checked**: Cloudflare's Durable Objects pages (SQLite-backed classes, the synchronous KV API,
  input and output gates, RPC, alarms) and the Vitest plugin's helpers (`runInDurableObject`,
  `runDurableObjectAlarm`), plus the runtime types step 10 generated (`getByName`, `SyncKvStorage`,
  `setAlarm`).
- **Accounts counted** (names and counts only): Neon 10 of 10 branches, Hyperdrive 9 of 10
  configurations, D1 7 of 10 databases. The learner chooses how to make room before the live setup
  (research R14).
- **Design**:
  - one `UserState` object per person per company, named only through `tenantObjectName`, reached
    by RPC from the stateless `createMcpHandler`;
  - storage: `draft`, `sending` and `recent_writes`, written synchronously;
  - a rolling 60-second limit of 20, checked first in all nine write tools, failing closed;
  - `submit_draft` sends in two steps (the object's mark, `create_order`'s function in one write
    transaction, then clear), so one draft never becomes two orders;
  - one alarm per object, set for whatever goes stale next, so an idle object ends up empty.
- **Spec amendments**: FR-006 (the "being sent" mark), FR-021 (old change times deleted one minute
  after the last change), and a clarification of "accepted" in FR-015.
- **Gates**: G1 to G7 pass before and after design; `update-agent-context.ps1` skipped (it rewrites
  CLAUDE.md).
- **ADR suggestion**: `/sp.adr per-user-state-durable-objects`, waiting for the learner's consent.

## Outcome

- ✅ Impact: plan, research (R1 to R14), data model, two contracts and quickstart written for step 11.
- 🧪 Tests: none run (planning only).
- 📁 Files: six planning files in specs/step-11-durable-objects/.
- 🔁 Next prompts: /sp.tasks, then /sp.implement, under the same "haaaa".
- 🧠 Reflection: the free-plan counts came before the design was final, so the live setup's one
  question can offer real options instead of failing halfway.

## Evaluation notes (flywheel)

- Failure modes observed: none in this stage.
- Graders run and results (PASS/FAIL): constitution gates G1 to G7, PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): none.
