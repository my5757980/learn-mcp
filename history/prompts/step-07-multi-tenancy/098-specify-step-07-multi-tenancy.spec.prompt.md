---
id: 098
title: Specify step 07 multi-tenancy
stage: spec
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-07-multi-tenancy
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-07", "specify", "multi-tenancy", "tenant-context", "dedicated-database", "fde-hackathon"]
links:
  spec: specs/step-07-multi-tenancy/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-07-multi-tenancy/spec.md
 - specs/step-07-multi-tenancy/checklists/requirements.md
 - history/prompts/step-07-multi-tenancy/098-specify-step-07-multi-tenancy.spec.prompt.md
tests:
 - spec quality checklist: all items pass, iteration 1
---

## Prompt

haaaaaahaaaa

(The learner's answer to "Step 07 shuru karein?". /sp.specify ran with this input:)

Step 07 of the learn-mcp bootcamp: step-07-multi-tenancy (multi-tenant architecture: a TENANCY.md decision record comparing shared schema with row-level security, schema per tenant and database per tenant, with shared tables for most companies and a dedicated Neon database for an enterprise tier; one tenant context { orgId, userId, role, tier } resolved once per request from the verified token, with membership and role re-checked against the database on every request; tenant-scoped helpers tenantKey() for KV keys, tenantObjectName() for Durable Object names and a TenantEnvelope type for later queue messages, Workflow runs, tasks and events; a tenants table and a tenant router that sends shared-tier companies through the shared Hyperdrive config with the company set per transaction, and an enterprise company through its own Hyperdrive config to its own Neon database, with the same migrations run across every tenant database; company tools list_my_companies, get_company_settings, an admin-only update_company_settings stored in Neon and cached in Workers KV under org:<orgId>:settings, and admin-only invite_member and remove_member through Better Auth's organization data, with invitations accepted on a signed-in page; optional per-company single sign-on; and a cross-tenant test suite in test/tenancy/ for one shared-tier and one dedicated-tier company), as described in learn-mcp/step-07-multi-tenancy/README.md, building on step 06's live server (Better Auth sign-in on D1 with companies and roles, the sales database on Neon reached only through Hyperdrive as a least-privilege connector role with forced row-level security set per transaction by forTenant, and the list_orders, get_sales_summary, create_order, describe_schema, answer_business_question, compare_designs and list_company_members tools) for the client Stockroom.

(Then the learner answered three questions:
- "Invitation kaise qubool ho?": "Link + wohi email (Recommended)"
- "Company settings ka tools par kya asar ho?": "Save + 2 asar (Recommended)"
- "Optional per-company SSO bhi banayein?": "Abhi chhod do (Recommended)")

## Response snapshot

- **Read**: step 07's README, without its Practice questions section and their answers; step 06's
  spec for its layout; step 06's tenant module and sign-in tables (Better Auth already has an
  `invitation` table; the server has no resources or prompts).
- **The spec** (`specs/step-07-multi-tenancy/spec.md`), with six stories:
  - US1 (P1): one tenant context per call (company, person, role, tier, request ID), removal and
    demotion on the next call, unknown fields refused, and the key, object-name and envelope helpers
  - US2 (P2): the dedicated database, the tier records, one router, migrations across every tenant
    database, and TENANCY.md's comparison and decision
  - US3 (P3): company settings, with the currency label and the large-order mark, cached under the
    company's key
  - US4 (P4): list_my_companies, invite_member (link plus matching email, 48 hours), remove_member,
    and a person in two companies picking each in turn
  - US5 (P5): the cross-tenant suite in test/tenancy/, nine kinds of attempt, both directions
  - US6 (P6): live in claude.ai and ChatGPT, with which database each company's queries reached
- **The rest**: 46 functional requirements, 14 success criteria, the edge cases, the assumptions,
  the dependencies and out of scope.
- **The checklist** passed on iteration 1.
- As in steps 01 to 06, create-new-feature.ps1 was not run, so no branch was made: the folder
  resolves with `SPECIFY_FEATURE=step-07-multi-tenancy` on `main`.

## Outcome

- ✅ Impact: step 07 has a reviewed spec with the learner's three choices built in.
- 🧪 Tests: the spec quality checklist passed.
- 📁 Files: listed above.
- 🔁 Next prompts: /sp.plan for step 07, which creates the Neon branches `step-07` and `step-07-dev`
  after the learner's yes.
- 🧠 Reflection: step 04's unverified addresses make the README's "verified email" impossible as
  written, so the invitation choice had to go to the learner before the spec.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS (16 of 16).
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): ask the step's open choices in one question set before
  writing the spec, as done here.
