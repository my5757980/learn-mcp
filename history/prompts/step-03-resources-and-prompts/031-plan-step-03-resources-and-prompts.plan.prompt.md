---
id: 031
title: Plan step 03 resources and prompts
stage: plan
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["plan", "step-03", "resources", "prompts", "notifications", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-03-resources-and-prompts/plan.md
 - specs/step-03-resources-and-prompts/research.md
 - specs/step-03-resources-and-prompts/data-model.md
 - specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md
 - specs/step-03-resources-and-prompts/quickstart.md
 - specs/step-03-resources-and-prompts/spec.md
 - specs/step-03-resources-and-prompts/checklists/requirements.md
 - history/prompts/step-03-resources-and-prompts/031-plan-step-03-resources-and-prompts.plan.prompt.md
tests:
 - setup-plan.ps1 -Json with SPECIFY_FEATURE=step-03-resources-and-prompts copied the plan template on main
 - UriTemplate("note://{id}") match table (scratch script against the installed SDK)
 - Inspector 2.17.0 --cli --help (resource and prompt flags confirmed)
---

## Prompt

/sp.plan haaa

(In reply to "Plan banaun?". The learner ran /sp.plan with "haaa" ("yes") as its input.)

## Response snapshot

Setup: ran setup-plan.ps1 with SPECIFY_FEATURE on main. Skipped update-agent-context.ps1, because it rewrites the bootcamp-owned CLAUDE.md.

Research, checked in the installed packages (the same pins as step 02) rather than assumed:
- R1: the Agents `createMcpHandler` exposes `notify: sdkHandler.notify`. `resourcesChanged()` publishes to `subscriptions/listen` streams on an in-memory bus, one per handler. Agents refuses a `bus` option, so only listeners in the same isolate hear it. That is why the notification is a best-effort hint.
- R2: the `subscriptions/listen` filter, acknowledgement and subscription-id stamping. 2025-era clients get 405 on GET, so they get no notifications.
- R3: `McpServer` defaults every `listChanged` to true, and the listen router honors only declared capabilities. So the server declares tools and prompts as `listChanged: false`, and resources as `true`.
- R4: `ResourceNotFoundError` gives -32602 with `data.uri`, as the spec requires. A scratch match table shows that addresses outside `note://{id}` get the SDK's `Resource not found: <uri>`.
- R5: `McpServer`'s `resources/list` ignores the cursor and drops `nextCursor`. So it is replaced after `registerResource` with a paged handler (50, cursor = last ID). `setRequestHandler` replaces silently, and wrong ordering throws at start-up.
- R6: cache defaults are `ttlMs: 0` and `private`, and are kept.
- R7: the prompt arguments come from the input JSON Schema. `completable` sits inside `.optional()`. The SDK reports bad arguments as -32602 "Invalid arguments for prompt …".
- R8: text-only prompt messages, built by a pure `buildSummaryPrompt({ now, tag })`. They hold no note text.
- R9: the headers a curl request needs: `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` for `tools/call`, `prompts/get` and `resources/read`.
- R10: the official docs (MCP spec pages, Anthropic and OpenAI pages, read 2026-12-03) say nothing either way on client support for resources and prompts. One Anthropic article returns 404. The live checks decide, with the Inspector as the fallback.
- R11: the Inspector CLI flags were confirmed with --help.
- R12: the client's `listen()` drives the notification tests. 60 notes are seeded through the store.
- R13: the copy list. The bad-vs-good exercise and step 02's evidence are not copied.

Design files:
- data-model.md: nothing new is stored. Covers the note resource, the page, the prompt window and the change event.
- The contract covers the exact capabilities, the template, list and read shapes, every error message, the prompt list and get (the full message text), completion, and the notification frames.
- quickstart.md: setup, Inspector, the two curl commands, deploy and demo seed, the client checks (step 02's connector turned off), and the Inspector fallback screenshots.

Spec amendments, with the checklist re-passed:
- FR-006 and SC-005: the "list again" hint is required only for `note://` addresses.
- User Story 1, scenario 4.
- The client-support assumption now records the doc check.

All seven Constitution gates pass, before and after design. No ADR was suggested: every decision stays inside this step and can be reversed.

## Outcome

- ✅ Impact: Step 03 has a plan that names every SDK call it relies on, with evidence. That includes the resource-list paging gap and the in-memory notification bus, which the NOTES explanation needs.
- 🧪 Tests: none run yet. The plan maps each requirement to a test file or a manual check (G4).
- 📁 Files: plan.md, research.md, data-model.md, the contract, quickstart.md, spec and checklist amendments, this PHR.
- 🔁 Next prompts: /sp.tasks.
- 🧠 Reflection: reading the SDK's compiled handlers found two facts no doc mentioned: resources/list can't page, and an unmatched URI gets the SDK's own error. Both changed the design and the spec.

## Evaluation notes (flywheel)

- Failure modes observed: the client-support docs were silent, and one Anthropic article is 404. Recorded as unknown rather than assumed.
- Graders run and results (PASS/FAIL): Constitution Check PASS, before and after design; spec quality checklist PASS after the amendments.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): if the in-process listen stream does not stream under the Vitest plugin, fall back to reading the SSE body directly (R12).
