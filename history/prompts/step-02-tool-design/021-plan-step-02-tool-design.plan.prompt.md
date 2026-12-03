---
id: 021
title: Plan step 02 tool design
stage: plan
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-02-tool-design
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["plan", "step-02", "workers-kv", "tool-design"]
links:
  spec: specs/step-02-tool-design/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-02-tool-design/plan.md
 - specs/step-02-tool-design/research.md
 - specs/step-02-tool-design/data-model.md
 - specs/step-02-tool-design/contracts/mcp-tools.md
 - specs/step-02-tool-design/quickstart.md
 - history/prompts/step-02-tool-design/021-plan-step-02-tool-design.plan.prompt.md
tests:
 - setup-plan.ps1 -Json with SPECIFY_FEATURE=step-02-tool-design → plan template copied to specs/step-02-tool-design/plan.md
---

## Prompt

/sp.plan haaa

## Response snapshot

The run had two parts, because the usage limit cut the first one short.

**Part 1, Phase 0.** Ran setup-plan with SPECIFY_FEATURE=step-02-tool-design. Checked the facts against current sources:
- `wrangler kv namespace create --binding --update-config` (4.170.0)
- Zod 4.6.7's `z.iso.date()` calendar regex
- the vitest plugin's isolated per-test storage
- the KV docs: list order by UTF-8 bytes, at most 1,000 keys per list, metadata up to 1,024 B, 1 write per second per key, up to 60 s to reach other locations, and 1,000 writes a day on the free plan

Wrote plan.md (gates G1–G7 pass; G2 records the KV key-prefix reading) and research.md R1–R8.

**Part 2, Phase 1, after the limit reset.** Checked the installed packages:
- `createMcpHandler`'s factory gets no `env`: `agents`' handler-stateless:350 drops it. So `store.ts` reads `env.NOTES` from `cloudflare:workers` (R9).
- The SDK converts schemas with `io: 'input'`, so defaults stay optional (R10).

Wrote three files:
- data-model.md:
  - the Note fields and rules
  - cleanLine and matchKey (worked out at list time; `accountKey` dropped from metadata)
  - the 120-unit preview, without splitting emoji
  - the KV key, value and metadata layout, with a metadata size bound of about 770 B
  - the lifecycle, consistency and budgets
- contracts/mcp-tools.md:
  - for each tool: title, description (starting with the user's words), input and output, annotations, and the text format
  - the shared field messages and the handler errors
  - untrusted note text JSON-quoted and labelled as data
  - the bad tool `add`, with six differences, and the bad-vs-good test payloads
- quickstart.md:
  - create the store (announced first)
  - test, then inspect with eight calls
  - deploy only with approval
  - connect both clients, with step 01 turned off in Claude
  - the five prompts that name no tool, with the right tool for each
  - wrangler tail as proof, then finish

Updated plan.md:
- the post-design re-check (all gates ✅)
- the source tree, adding text.ts and createServer() with no env
- the design notes
- removed the Status section

Skipped update-agent-context.ps1, because it rewrites the bootcamp CLAUDE.md.

## Outcome

- ✅ Impact: Step 02's design is complete and checked against the installed SDK, `agents` and the KV docs. It is ready for /sp.tasks.
- 🧪 Tests: none (planning). The contract defines what contract.test.ts and bad-vs-good.test.ts must check.
- 📁 Files: plan.md, research.md, data-model.md, contracts/mcp-tools.md, quickstart.md, this PHR
- 🔁 Next prompts: /sp.tasks
- 🧠 Reflection: Reading the installed `agents` code found that the handler drops `env`. The first plan's "pass env to createServer" would have failed at implement time.

## Evaluation notes (flywheel)

- Failure modes observed: The usage limit cut part 1 short. In part 1, the env path was assumed without being checked; it was fixed in part 2.
- Graders run and results (PASS/FAIL): Constitution gates G1–G7 PASS (before and after design)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Check runtime wiring claims against the installed package code before writing them into the plan.
