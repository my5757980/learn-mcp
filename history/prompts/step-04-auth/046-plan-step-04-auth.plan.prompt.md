---
id: 046
title: Plan step 04 auth
stage: plan
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["plan", "step-04", "auth", "better-auth", "d1", "tenants", "roles", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/plan.md
 - specs/step-04-auth/research.md
 - specs/step-04-auth/data-model.md
 - specs/step-04-auth/contracts/http-and-mcp.md
 - specs/step-04-auth/quickstart.md
 - specs/step-04-auth/spec.md
 - specs/step-04-auth/checklists/requirements.md
 - history/prompts/step-04-auth/046-plan-step-04-auth.plan.prompt.md
tests:
 - setup-plan.ps1 -Json with SPECIFY_FEATURE=step-04-auth copied the plan template on main
 - npm view confirmed better-auth, @better-auth/mcp, @better-auth/cimd and auth at 1.7.29
 - type and build files of the installed packages were read for every claim in research.md
---

## Prompt

/sp.plan haaa

(In reply to "Ab plan shuru karun?". "haaa" means "yes".)

## Response snapshot

Research. Each claim was checked in installed packages or on official pages, not taken from memory:
- **Better Auth packages**:
  - Installed `better-auth`, `@better-auth/mcp` and `@better-auth/cimd` 1.7.29 in the scratchpad
    and read their types and builds.
  - `mcp()` is the OAuth provider. `requireMcpAuth` checks the signature, issuer, audience, expiry
    and `azp` in-process, and builds the RFC 9728 401.
  - `postLogin`, `consentReferenceId` and `customAccessTokenClaims({ referenceId })` let a person
    choose a company at connect and carry it as `org_id`.
  - `cimd()` needs our own fetcher that refuses redirects.
  - D1 is detected natively. `disabledPaths` applies only to HTTP routing. The router accepts only
    JSON.
  - The provider has no ID-JAG grant, so Enterprise-Managed Authorization is written up, not built.
- **The MCP SDK and Agents** (step 03's install): the server factory receives `authInfo`, and the
  Agents `fetch(request, { authInfo })` forwards it. The notifier reaches every listener, and
  Agents refuses a custom bus, so the list-changed hint is dropped.
- **Cloudflare docs**:
  - The free plan allows 10 ms of CPU per request (Error 1102).
  - Web Crypto has PBKDF2 and Ed25519, and argon2 is unsupported.
  - Better Auth's default password hash is pure-JS scrypt. So passwords use PBKDF2, and the CPU
    time is measured after deploy.
- **The MCP spec and OpenAI docs**:
  - Client ID metadata documents are preferred, and dynamic registration is deprecated as a
    fallback.
  - ChatGPT uses `https://chatgpt.com/oauth/client.json` with the stable redirect when the server
    supports issuer identification.
  - Claude's help page returned 404, so its way is recorded in the live check.

Artifacts:
- **research.md**: R1 to R20, covering the pins, placement, D1 and the CLI, tokens, the company in
  the token, the per-request role, the personal company, registration, the fetcher, hashing,
  secrets, pages and CSRF, CORS, rate limits, the per-request instance, the dropped hint,
  discovery, tests, EMA and the live checks.
- **data-model.md**: the D1 tables, the identity, the token claims, the KV keys and the state
  changes.
- **contracts/http-and-mcp.md**: the routes, the 401 and 403 shapes, the pages, the
  `list_company_members` contract, the fetcher's rules and the hash format.
- **quickstart.md**: setup, schema, tests, the Inspector, deploy, client checks and the defence.
- **plan.md**: Technical Context, the Constitution Check (G1 to G7 pass before and after design),
  the structure, design notes, one spec amendment and the complexity table.
- **spec.md**: one assumption added (lighter password method, a known limit). The checklist still
  passes.

Skipped: `update-agent-context.ps1`, because it rewrites the bootcamp-owned CLAUDE.md.

ADR suggested (not created): the step 04 sign-in architecture.

## Outcome

- ✅ Impact: Step 04 has a verified plan ready for /sp.tasks.
- 🧪 Tests: none run yet. The test files are named per requirement in the Constitution Check.
- 📁 Files: plan.md, research.md, data-model.md, contracts/http-and-mcp.md, quickstart.md, the spec
  assumption and the checklist note.
- 🔁 Next prompts: /sp.tasks, and /sp.adr step-04-sign-in-architecture if the learner wants the ADR.
- 🧠 Reflection: Reading the installed types changed three choices: the fetcher is required, the
  default hash would break the free plan, and the hint can't be scoped.

## Evaluation notes (flywheel)

- Failure modes observed: the Claude help-center page returned 404, and the Cloudflare pages don't
  state the PBKDF2 iteration cap, so both are left to tests and live checks.
- Graders run and results (PASS/FAIL): Constitution Check PASS (pre- and post-design)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): measure sign-in CPU in `wrangler tail` right after the
  first deploy, before the client checks.
