---
id: 030
title: Specify step 03 resources and prompts
stage: spec
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["spec", "step-03", "resources", "prompts", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-03-resources-and-prompts/spec.md
 - specs/step-03-resources-and-prompts/checklists/requirements.md
 - history/prompts/step-03-resources-and-prompts/030-specify-step-03-resources-and-prompts.spec.prompt.md
tests:
 - check-prerequisites.ps1 -Json -PathsOnly with SPECIFY_FEATURE=step-03-resources-and-prompts resolves specs/step-03-resources-and-prompts on main
---

## Prompt

haaaa shuruuu karoooo

(In reply to "Step 03 shuru karun?". Taken as starting step 03, so /sp.specify ran with this input:)

Step 03 of the learn-mcp bootcamp: step-03-resources-and-prompts (resources and prompts, the other two MCP primitives), as described in learn-mcp/step-03-resources-and-prompts/README.md, building on step 02's live notes server for the client Stockroom.

## Response snapshot

Setup:
- Read step-03-resources-and-prompts/README.md as the source.
- As in steps 01 and 02, did not run create-new-feature.ps1, because it runs git checkout -b. Created specs/step-03-resources-and-prompts/ by hand instead. check-prerequisites confirmed the paths resolve on main.
- Asked one question before writing, because step 02's notes have no tags while the README's prompt takes a `tag`. The learner chose "tag = the note's kind" (call, meeting, email, visit or other), which changes nothing in the notes.

Spec contents:
- Four user stories:
  - P1: attach a note to a chat in Claude (resources at `note://<id>`, the template `note://{id}`, list and read)
  - P2: a manager runs `summarize_notes`, with an optional tag, over the last 7 days
  - P3: clients hear when the list of notes changes (list-changed notification, best effort)
  - P4: ChatGPT keeps the notes tools, with an honest record of what it shows and the MCP Inspector as a fallback
- FR-001 to FR-017:
  - step 02's tools unchanged
  - every note is a resource: a title (account, kind, date), a 120-character description, plain-text content (the note's text only), newest first, 50 per page
  - clear errors for unknown, malformed and foreign addresses
  - list-changed after each successful save or delete, which never fails the tool
  - exactly one prompt with one optional tag; any letter case is accepted; other values get an error listing the allowed ones
  - the prompt's messages name the window with real dates, group by account, say how to gather notes (paging until past the window) and mark note text as data
  - Claude attach and prompt menus, the ChatGPT record, the Inspector proof
  - the NOTES.md explanations the README asks for
  - untrusted data, a separate Worker and storage, no secrets, URL first and Reflection last
- SC-001 to SC-008:
  - 0, 1, 25 and 60 notes listed exactly once and read back unchanged (Urdu and emoji)
  - attach in under a minute in Claude
  - the prompt's window checked with a fixed clock, plus two live runs in Claude (no tag and `meeting`) with log proof
  - the notification arrives within 2 seconds (2 of 2)
  - five bad inputs get actionable errors
  - step 02's tool tests still pass
  - steps 01 and 02 still live
  - a complete tagged folder
- Done when: "in Claude, a note can be attached from the live server and `summarize_notes` runs and produces a summary, the MCP Inspector lists and reads a note resource and gets the prompt from the live `/mcp` address, the step 02 notes tools still work in both clients, NOTES.md records how ChatGPT shows resources and prompts, and no secret is committed".
- The quality checklist passed on iteration 2. Iteration 1 fixed five issues:
  - a protocol term in FR-009
  - a live check that a fresh store can't run
  - FR-016's wording
  - jargon in an assumption, checked against the roadmap
  - Claude support stated as fact, now an expectation the plan verifies, with the Inspector fallback

## Outcome

- ✅ Impact: Step 03 has a testable spec tied to its README and Stockroom's two asks, attach a note and a ready-made summary, ready for /sp.plan.
- 🧪 Tests: SpecKit path resolution verified on main.
- 📁 Files: spec.md, checklists/requirements.md, this PHR.
- 🔁 Next prompts: /sp.plan. It should check, against current docs, how claude.ai, Claude Desktop and ChatGPT show resources and prompts, and how `createMcpHandler` sends list-changed notifications.
- 🧠 Reflection: The README's `tag` didn't match the step 02 data model. Asking one question kept the README's name without reshaping the notes.

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): spec quality checklist PASS (iteration 2)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
