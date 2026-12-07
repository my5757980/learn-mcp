---
id: 099
title: Plan step 07 multi-tenancy
stage: plan
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-07-multi-tenancy
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-07", "plan", "multi-tenancy", "router", "dedicated-database", "neon-branches", "fde-hackathon"]
links:
  spec: specs/step-07-multi-tenancy/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-07-multi-tenancy/plan.md
 - specs/step-07-multi-tenancy/research.md
 - specs/step-07-multi-tenancy/data-model.md
 - specs/step-07-multi-tenancy/contracts/mcp-tools.md
 - specs/step-07-multi-tenancy/contracts/pages.md
 - specs/step-07-multi-tenancy/contracts/db-scripts.md
 - specs/step-07-multi-tenancy/quickstart.md
 - specs/step-07-multi-tenancy/spec.md (Assumptions: the branches, the dedicated database, the dedicated company; FR-025 and SC-005: the settings time)
 - history/prompts/step-07-multi-tenancy/099-plan-step-07-multi-tenancy.plan.prompt.md
tests:
 - Constitution Check G1 to G7: pass before Phase 0 and after Phase 1
 - Neon: branches step-07 (from step-06) and step-07-dev (from step-07) created with neonctl --no-secrets; the project lists 7 branches
---

## Prompt

/sp.plan haaaaa

(The learner's answer to: "Ab plan shuru karoon? Is mein Neon par step 07 ki do nayi branches
banengi.")

## Response snapshot

- **Neon**: `step-07` from `step-06`, and `step-07-dev` from `step-07`, made without secrets. 7 of
  the project's 10 branches.
- **Checked in the docs and the code**:
  - Neon's Free plan allows 100 projects and 10 branches per project.
  - Better Auth's acceptInvitation needs a session whose email matches; invitations last 48 hours by
    default; the docs advise verified email when unverified sessions are allowed (recorded as the
    learner's chosen limit).
  - `disabledPaths` applies only to Better Auth's HTTP router, so the server's own page can still
    call acceptInvitation.
  - The MCP server package checks arguments with the tool's schema, so strict objects refuse unknown
    fields. Its `tools/call` handler catches the refusal and returns it as `isError: true`, naming
    the field, which is what step 06's questions test already expects.
  - neonctl 9.13.0 has `databases create --branch --name --owner-name` and `connection-string
    --role-name --database-name`, as the quickstart uses.
  - KV changes reach other locations within 60 seconds.
  - Step 06's role migrations are `IF NOT EXISTS` and grant on `current_database()`, so they run in
    a second database on the same branch.
- **Decisions** (research R1 to R23):
  - the dedicated database `tenant_saffron` is a second database on both step branches, and a Neon
    project per company is recorded as the production choice
  - tier records go in a `tenants` table in the shared database, cached in KV for 5 minutes, with
    shared-tier as the default
  - the router is the only reader of Hyperdrive bindings, with a fixed binding map that fails closed
  - settings go in `company_settings` in every tenant database, with column-limited UPDATE for the
    connector, and a KV copy that expires after 60 seconds. A read can refill the old copy just
    after an update, so FR-025 and SC-005 now say 60 seconds usually and about 2 minutes at worst
  - the large mark is an exact BigInt paisa comparison
  - invitations go through Better Auth's adapter, and are accepted on a new page through
    `auth.api.acceptInvitation`
- **Documents**: plan.md (every gate passes before and after the design), research.md,
  data-model.md, contracts (12 tools, the invitation page, the database scripts) and quickstart.md.
- `update-agent-context.ps1` was skipped, as in steps 01 to 06.
- Not created yet, each waiting for a yes: the D1 database, the two `tenant_saffron` databases, the
  Hyperdrive configurations, the KV namespace, the secret and the deploy.
- ADR suggested in plan.md only (tenant routing), waiting for consent.

## Outcome

- ✅ Impact: step 07 has a full plan that traces to every README prompt, with the learner's three
  choices built in.
- 🧪 Tests: the Constitution Check passed twice.
- 📁 Files: listed above.
- 🔁 Next prompts: /sp.tasks for step 07.
- 🧠 Reflection: the branch-per-step model decided where the dedicated database lives. A Neon project
  per company is better isolation, but it would double the branch work in every later step.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): Constitution Check PASS (7 of 7, twice).
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): read the installed packages' source for behaviour the
  docs leave open (here `disabledPaths` and argument checks) before designing around it.
