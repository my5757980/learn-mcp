---
id: 125
title: Plan step 10 skills over MCP
stage: plan
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-10-skills-over-mcp
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-10", "skills-over-mcp", "plan", "tenant-isolation", "caching"]
links:
  spec: specs/step-10-skills-over-mcp/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-10-skills-over-mcp/plan.md
 - specs/step-10-skills-over-mcp/research.md
 - specs/step-10-skills-over-mcp/data-model.md
 - specs/step-10-skills-over-mcp/contracts/mcp-skills.md
 - specs/step-10-skills-over-mcp/contracts/mcp-tools.md
 - specs/step-10-skills-over-mcp/quickstart.md
tests:
 - Constitution Check G1 to G7: passed before Phase 0 and after Phase 1
---

## Prompt

specs/step-10-skills-over-mcp/spec.md (step 10 on main, no feature branch; same approach as step 09's plan)

(Run by Claude as part of the learner's "haaaa" to start step 10, after /sp.specify.)

## Response snapshot

Skipped two scripts, as in step 09:

- `setup-plan.ps1`: it expects a feature branch, and work stays on `main`.
- `update-agent-context.ps1`: it rewrites the bootcamp-owned `CLAUDE.md`.

Read the installed SDK 2.4.0's skills extension:

- **Server**: `SkillsExtension`, `SkillSource`, `skillEntry` and `memorySkillFiles`. Unknown
  addresses get -32602 from `skills/get` and "resource not found" from `resources/read`. The default
  cache scope is private. Digests are `sha256:<hex>` over the bytes served.
- **Client**: `SkillsClient`, whose reads check each file's size and digest.

A background agent read three pages: the extension's overview, its beta specification with the
security considerations, and the client matrix. The matrix shows no Skills entry for Claude and
"Partial" for ChatGPT, with no date.

Wrote:

- **plan.md**: the summary, the Technical Context, the Constitution Check (G1 to G7 passed twice),
  the structure, the design notes, the known limits, the spec amendments and the ADR suggestion.
- **research.md**: R1 to R13.
- **data-model.md**: `company_playbooks` and `company_playbook_entries`, with the limits and rights.
- **contracts/mcp-skills.md**: `skills/list`, `skills/get` and `resources/read`, and both `SKILL.md`
  layouts.
- **contracts/mcp-tools.md**: `update_company_playbook`.
- **quickstart.md**: setup, tests, live checks and the prompts for each client.

The main decisions:

- One `SkillSource` per request, closed over the tenant context.
- Fixed, company-free addresses: `skill://stockroom/monthly-sales-review/SKILL.md` and
  `skill://stockroom/company-playbook/SKILL.md`.
- The playbook is rendered from Neon on every request, with no cache, and every result has
  `ttlMs: 0` and `cacheScope: "private"`.
- Values are JSON-quoted under fixed headings, with tight character rules.
- The tool mirrors `update_company_settings`.
- The shared skill is embedded by a `build:skills` step, as step 09 embeds its screens.

Spec amendments:

- **FR-014**: the tool saves only the parts given.
- **FR-013 and FR-015**: the character rules are tightened.

## Outcome

- ✅ Impact: step 10 has a plan ready for /sp.tasks.
- 🧪 Tests: none run (plan stage). The Constitution Check passed.
- 📁 Files: six plan files under `specs/step-10-skills-over-mcp/`.
- 🔁 Next prompts: /sp.tasks, then /sp.implement (copy step 09 first). The ADR
  `per-company-skills-source` is offered only with the learner's consent.
- 🧠 Reflection: the SDK already does the protocol work. The step's real decisions are which skills
  each caller sees, what an address may name, and what may be cached.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): Constitution Check PASS (G1 to G7, twice).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): confirm at build time that `attach` works on the
  per-request server that `createMcpHandler` builds, and that `resources/read` of a skill file
  carries `cacheScope: "private"` on 2026-07-28.
