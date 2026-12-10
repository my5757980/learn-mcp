---
id: 129
title: Specify step 11 durable objects
stage: spec
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-11-durable-objects
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-11", "durable-objects", "spec", "rate-limit", "tenant-isolation"]
links:
  spec: specs/step-11-durable-objects/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-11-durable-objects/spec.md
 - specs/step-11-durable-objects/checklists/requirements.md
tests:
 - Spec quality checklist: two gaps on the first check, both fixed; every item passed on the second
---

## Prompt

haaaa

(The learner's answer to "Aap kahein to step 11 (Durable Objects) shuru kar doon." Claude's work was
then interrupted, and the learner wrote: "continue". Claude then ran /sp.specify with this
description: "Step 11 of the learn-mcp bootcamp: step-11-durable-objects (Per-User State with
Durable Objects). Copy step 10 into step-11-durable-objects as its own Worker learn-mcp-step-11 with
its own resources (AGENTS.md "Copying a step"). Add a UserState Durable Object, bound in the same
Worker that serves /mcp, one per signed-in user and company, named only with the step 7
tenantObjectName helper (org:<orgId>:user:<userId>) from the verified token, never from tool input;
the /mcp handler stays stateless (createMcpHandler), unlike the old McpAgent pattern of one Durable
Object per MCP session. The object holds a draft order and a rate-limit counter. New tools
add_to_draft, view_draft, clear_draft and submit_draft build an order over several calls;
submit_draft validates the draft, creates the order in Neon with the existing create_order logic, and
clears the draft only after the order is saved, with the right tool annotations. Every write tool
checks a per-user limit of at most 20 write-tool calls per minute first, and when it is exceeded
returns a clear, recoverable error that tells the model when to try again. An alarm clears a draft
left untouched for 24 hours. Tests: two users with the same user ID in different companies never
share an object; the limit holds under truly simultaneous calls; the cross-tenant suite still
passes. Deploy, then test in claude.ai and ChatGPT: build a draft order over several messages,
submit it, and trigger the rate limit (some clients run "parallel" calls one after another while the
limit refills, so ask for enough calls to pass it at that pace); show where to see the Durable Object
in the Cloudflare dashboard. Screenshots claude.png and chatgpt.png show a draft built over several
messages and submitted, plus the rate-limit error.")

## Response snapshot

Checked first that the fork was in step with the bootcamp (0 commits behind, after step 10's merge)
and that the working tree was clean apart from PHRs 109 and 110. Read the step 11 README without its
Practice questions. Checked step 10's code for facts the spec relies on: the step 7
`tenantObjectName` helper exists; `create_order` is for every member, with at most 20 lines, each
product once and quantities from 1 to 1,000, and is not idempotent; six tools write. Skipped the
feature-branch script, as on every step (specs live on `main`).

Wrote `specs/step-11-durable-objects/spec.md` with six user stories:

1. A rep builds an order over several messages (P1).
2. The rep sends the draft as a real order: cleared only after the save, kept on a failure or an
   unknown outcome, and never two orders from one draft (P1).
3. Each person's state stays their own: one store per person per company, named only from the
   verified sign-in (P1).
4. No one can make more than 20 changes in any 60 seconds, across every write tool, with a wait in the
   refusal, even for simultaneous calls (P2).
5. Forgotten drafts clean themselves up after 24 hours without a change (P3).
6. Live in Claude and ChatGPT, with the dashboard location and screenshots (P4).

27 functional requirements and 9 success criteria. No question was asked: the defaults (one draft
per person per company, `create_order`'s rules, prices and date taken at submit time, the nine write
tools sharing one rolling-minute limit, failing closed, viewing not counting as a change) are listed
under Assumptions. The quality checklist found two gaps on the first pass (the 20-of-25 measure
needs a quiet minute before it; one success measure named the hosting provider), both fixed.

## Outcome

- ✅ Impact: step 11's spec is ready for planning.
- 🧪 Tests: none ran; the spec quality checklist passes.
- 📁 Files: the spec and its checklist.
- 🔁 Next prompts: /sp.plan, then /sp.tasks and /sp.implement, as part of the learner's "haaaa".
- 🧠 Reflection: grounding each default in the existing code (the order rules, the write tools) kept
  the spec free of questions.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS on the second pass.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): none.
