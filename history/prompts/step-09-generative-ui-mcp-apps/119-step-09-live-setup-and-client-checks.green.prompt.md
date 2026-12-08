---
id: 119
title: Step 09 live setup and client checks
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-09", "mcp-apps", "deploy", "claude-ai", "chatgpt", "tenant-isolation"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-09-generative-ui-mcp-apps/wrangler.jsonc
 - step-09-generative-ui-mcp-apps/NOTES.md
 - step-09-generative-ui-mcp-apps/claude.png
 - step-09-generative-ui-mcp-apps/claude-form.png
 - step-09-generative-ui-mcp-apps/claude-dark.png
 - step-09-generative-ui-mcp-apps/chatgpt.png
 - specs/step-09-generative-ui-mcp-apps/tasks.md
tests:
 - Live script check as both made-up admins: 16 tools, three screen links under both keys, the three screens identical to the local build, open_order_form answering
 - claude.ai: the twelve prompts (11 as expected), Show more orders, a grouping change, a two-line order from the form, "What did I just order?", dark mode, keyboard only
 - ChatGPT: the twelve prompts (10 as expected), Show more orders, a grouping change, a two-line order from the form, "What did I just order?"
 - wrangler tail: 32 tool calls, all 200
---

## Prompt

Sirf step-09 (Recommended)

(The learner's answer to T036's one question for the live setup, during `/sp.implement Start with
Phase 1 and Phase 2; cloud resources, secrets and deploys wait for the learner's yes (T036).` It
approved the Neon branch `step-09` only (no `step-09-dev`), the D1 database, KV namespace, two
Hyperdrive configurations, `BETTER_AUTH_SECRET`, the deploy, and made-up test accounts and data.)

## Response snapshot

Made the `step-09` branch from `step-08` and the step's own Cloudflare resources, deployed
`learn-mcp-step-09` (version 2bddd33d, 297 ms startup), seeded two made-up admins (a shared-tier
company in PKR and Saffron Retail Group in AED) and checked both by script. Then connected the server
in claude.ai and ChatGPT and ran the twelve prompts and the screens' interactions, proving each call
with `wrangler tail`. The test browser couldn't open the sign-in pages on this network (Chrome's
encrypted hello to workers.dev was reset), so a forwarder on 127.0.0.1 outside the repo carried those
requests. Claude picked the expected screen 11 times in 12 and ChatGPT 10; the misses were ranking
questions that went to `answer_business_question`. Each company's admin saw only its own data.
Wrote the results, the live setup, the client differences, the known limits and the checklist status
into `NOTES.md`, added the cropped screenshots, restored the claude.ai connector toggles and the test
browser's settings, and started the round 1 review.

## Outcome

- ✅ Impact: step 09 is live and works in claude.ai and ChatGPT with all three screens; tasks T036 to
  T045 and T052 are done.
- 🧪 Tests: the live checks above; no code changed after the deploy, so the suite results from PHR 118
  still stand.
- 📁 Files: as listed above; the forwarder, the tail logs and the account file stay in the scratchpad.
- 🔁 Next prompts: round 1 review findings (T046), Codex round 2 with the learner's yes (T047), the
  final suite (T048), the contracts (T049), the Reflection from the learner's choices (T050), and
  the hand-off (T051).
- 🧠 Reflection: the model's choice depends on every tool's description, not only the linked ones; a
  step 05 tool named for the exact question beat the chart twice.

## Evaluation notes (flywheel)

- Failure modes observed: Node's fetch sets `Sec-Fetch-Mode: cors`, so Better Auth answered a page
  navigation with JSON until the forwarder used `node:https`; a redirect fulfilled by Playwright was
  not routed again; ChatGPT's message markers changed, so the answer was read from the page text.
- Graders run and results (PASS/FAIL): twelve prompts PASS 11/12 (Claude) and 10/12 (ChatGPT);
  interactions, dark mode, keyboard and tenant isolation PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): one sentence in `answer_business_question`'s description
  pointing chart requests to `get_sales_summary`, then the twelve prompts again.
