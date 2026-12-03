---
id: 020
title: Specify step 02 tool design
stage: spec
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-02-tool-design
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["spec", "step-02", "tool-design", "workers-kv", "fde-hackathon"]
links:
  spec: specs/step-02-tool-design/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-02-tool-design/spec.md
 - specs/step-02-tool-design/checklists/requirements.md
 - history/prompts/step-02-tool-design/020-specify-step-02-tool-design.spec.prompt.md
tests:
 - check-prerequisites.ps1 -Json -PathsOnly with SPECIFY_FEATURE=step-02-tool-design resolves specs/step-02-tool-design on main
---

## Prompt

haaaaa

(In reply to "Step 02 shuru karna ho to /sp.specify likh dena". Taken as starting step 02, so /sp.specify ran with this input:)

Step 02 of the learn-mcp bootcamp: step-02-tool-design (designing good tools), as described in learn-mcp/step-02-tool-design/README.md, building on step 01's live server for the client Stockroom.

## Response snapshot

Setup:
- Read step-02-tool-design/README.md as the source.
- As in step 01, did not run create-new-feature.ps1, because it runs git checkout -b and uses 001- folder names. Created specs/step-02-tool-design/ by hand instead. check-prerequisites confirmed the paths resolve on main.

Spec contents:
- Four user stories:
  - P1: save and find account notes from Claude (create, list, get)
  - P2: delete a note safely (destructive annotation, the client confirms)
  - P3: the same tools in ChatGPT
  - P4: the bad-vs-good design comparison
- FR-001 to FR-020:
  - exactly four tools; greet and get_time are removed
  - Note fields: account 1–100, text 1–2,000, kind enum call/meeting/email/visit/other, an optional real YYYY-MM-DD follow-up date, and server-set ID and created time
  - list returns newest first, an optional case-insensitive account filter, limit 1–50 (default 20), 120-character previews and paging
  - recoverable errors
  - annotations
  - names using the users' words, because claude.ai searches tools by them
  - shared storage, proven across requests
  - note text returned as marked data (untrusted output)
  - the bad tool kept off the live server, with a test
  - a separate Worker, so step 01 stays live
  - an Inspector check
  - five tool-free prompts per client
  - no sign-in, demo data only
  - no secrets
  - NOTES.md and the screenshots
- SC-001 to SC-008:
  - 5/5 right-tool picks per client
  - persistence across requests, and visible within a minute live
  - actionable errors for seven bad inputs
  - annotations, with ChatGPT confirming deletes
  - small list payloads
  - five or more comparison differences, backed by a test
  - step 01 still live, and no secret
- Done when: "all four notes tools work from the live /mcp address in both Claude and ChatGPT, the model picks the right notes tool for 5 of 5 realistic prompts in each client, notes survive across separate requests, and no secret is committed".
- The quality checklist passed on iteration 1, with no clarification markers. The defaults are recorded in Assumptions.

## Outcome

- ✅ Impact: Step 02 has a testable spec tied to its README, the rubric and Stockroom's notes feature, ready for /sp.plan.
- 🧪 Tests: SpecKit path resolution verified on main.
- 📁 Files: spec.md, checklists/requirements.md, this PHR.
- 🔁 Next prompts: /sp.plan (or /sp.clarify to change the note fields, limits or past-date rule).
- 🧠 Reflection: Step 01's live check found that claude.ai loads connector tools on demand. That made "names are search keys" a hard requirement (FR-009), and the success criteria use prompts that name no tool.

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): spec quality checklist PASS (iteration 1)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
