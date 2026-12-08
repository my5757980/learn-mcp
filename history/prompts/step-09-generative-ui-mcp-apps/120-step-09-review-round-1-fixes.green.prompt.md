---
id: 120
title: Step 09 review round 1 fixes
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-09", "mcp-apps", "review", "order-form", "sales-chart", "tests"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-09-generative-ui-mcp-apps/widgets/shared/call-tool.ts
 - step-09-generative-ui-mcp-apps/widgets/shared/use-screen.ts
 - step-09-generative-ui-mcp-apps/widgets/order-form/form-state.ts
 - step-09-generative-ui-mcp-apps/widgets/order-form/OrderForm.tsx
 - step-09-generative-ui-mcp-apps/widgets/order-form/main.tsx
 - step-09-generative-ui-mcp-apps/widgets/orders-table/main.tsx
 - step-09-generative-ui-mcp-apps/widgets/sales-chart/bars.ts
 - step-09-generative-ui-mcp-apps/widgets/sales-chart/main.tsx
 - step-09-generative-ui-mcp-apps/test/screen-arguments.test.ts
 - step-09-generative-ui-mcp-apps/test/widgets/call-tool.test.ts
 - step-09-generative-ui-mcp-apps/test/widgets/form-state.test.ts
 - step-09-generative-ui-mcp-apps/test/widgets/order-form.test.tsx
 - step-09-generative-ui-mcp-apps/test/widgets/bars.test.ts
 - step-09-generative-ui-mcp-apps/NOTES.md
 - specs/step-09-generative-ui-mcp-apps/contracts/screens-and-ci.md
 - specs/step-09-generative-ui-mcp-apps/contracts/mcp-tools.md
 - specs/step-09-generative-ui-mcp-apps/data-model.md
 - specs/step-09-generative-ui-mcp-apps/tasks.md
tests:
 - Red first: 11 new or changed screen tests failed before the fixes
 - Screens: 10 files, 113 tests pass (vitest.widgets.config.ts)
 - Server: 57 files, 799 tests pass, run in four sequential shards (test/screen-arguments.test.ts is new)
 - Type checks: tsc (server and tests) and tsc -p widgets pass
---

## Prompt

Sirf step-09 (Recommended)

(No new message from the learner. This record covers T046, round 1 of the end-of-step review,
during the same `/sp.implement` run that the learner's answer above approved. The review was done by
a second Claude agent, read only. It found two medium and four low problems, and each one was
checked against the code before it was fixed.)

## Response snapshot

Checked each finding against the code; all were real. Wrote failing tests first (11 failed), then:
- **No answer:** a screen's call that throws now says "No answer came back from the server", with
  the error's words. The table and the chart add "Try again". The order form gets a new final
  phase, `unknown`, which locks it and says to check the newest orders in the chat before recording
  again. Before this, it unlocked, so a lost answer could turn into a duplicate order.
- **Chart keys and labels:** bars and rows are keyed by month, product code or customer number. A
  customer's label starts with their number.
- **Form:** always sends `order_date`, and applies the shared product-code rule.
- **Screens:** each one listens for `toolcancelled` (with `addEventListener`, since the `on…` setters
  are deprecated), and a regrouping keeps the model's `limit`.
- **Tests:** `test/screen-arguments.test.ts` sends each screen's arguments to the real tools.
- **Not fixed:** the form isn't bound to its company. It is recorded as a known limit.

Then rebuilt the screens (452–459 KB) and ran the whole suite and both type checks. Updated the
contracts' "Changed while building" notes, `data-model.md`, the NOTES review section and Known
limits, and tasks.md (T046 done; T048 waits for a redeploy yes).

## Outcome

- ✅ Impact: the order form can no longer turn a lost answer into a second order, and the chart can
  no longer show a stale row for two customers with the same name and city.
- 🧪 Tests: 113 screen tests and 799 server tests pass; both type checks pass.
- 📁 Files: as listed above.
- 🔁 Next prompts: the learner's yes for a redeploy (T048) and a live re-check, Codex round 2 (T047),
  the Reflection (T050), and the hand-off (T051).
- 🧠 Reflection: the screens' pure modules were well tested, but the glue between them and the host
  was not. The worst bug sat in a `catch` that treated "no answer" like "refused".

## Evaluation notes (flywheel)

- Failure modes observed: an error path that gave the wrong advice ("try again" after a write that
  may have happened); React keys built from display text instead of an identity.
- Graders run and results (PASS/FAIL): widget suite PASS, Workers suite PASS (4 shards), tsc PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): bind the order form to its company, using a marker from
  `open_order_form` that `create_order` checks, if a later step needs it.
