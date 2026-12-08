---
id: 121
title: Step 09 Codex round 2 and redeploy
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-09", "review", "codex", "deploy", "live-check"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-09-generative-ui-mcp-apps/NOTES.md
 - specs/step-09-generative-ui-mcp-apps/tasks.md
tests:
 - Codex CLI round 2, read only, on a copy without secrets: no confirmed findings
 - Redeploy as version d8fa46e9 (5,462.22 KiB, 155 ms startup)
 - Live check as the made-up shared admin: 16 tools, three screens byte for byte the same as the local build, open_order_form in 2.0 s
---

## Prompt

Answers to three questions, picked in one dialog:

- "Review ke fixes abhi sirf computer par hain. Ab form ek jawab kho jaane par wahi order do baar
  save nahi karega, aur chart mein ek hi naam ke do customers alag dikhenge. Kya inhein step 09 ke
  live server par deploy kar doon? Uske baad ek live call check karunga." → "Haan, deploy karo
  (Recommended)"
- "Round 2 ka review Codex se karwaun? Codex sirf code padhega, kuch nahi badlega. Lekin step 09 ka
  code OpenAI ko jaayega." → "Haan, Codex chalao (Recommended)"
- "Live test mein 2 sawalon par model ne chart ki jagah step 05 ka text wala tool chuna tha. Kya us
  tool ki description mein ek line daal doon jo chart wale sawal chart tool ko bheje?" → "Nahi,
  NOTES mein rehne do (Recommended)"

## Response snapshot

Ran Codex first, so that any fix could go out in the same deploy. Codex worked on a copy of the
step's committable files in the scratchpad: no `.dev.vars`, no `.env` files, no `node_modules`, and
no bootcamp README. A secret scan of the copy found only the local test database's throwaway
strings and a made-up Neon host already committed in step 08. The run used read-only mode and
reasoning effort "none". Codex's shell failed to start in the Windows sandbox, so it read 35 files
through its Node tool. That tool runs outside the sandbox, but Codex's own record shows it only read
files inside the copy. It reported no confirmed findings. Then redeployed step 09 (version
d8fa46e9) and re-ran the live check, which matched all three screens to this build. Wrote the
redeploy and round 2 into `NOTES.md` and marked T047 and T048 done. The tool description stays
unchanged, as the learner chose.

## Outcome

- ✅ Impact: the round 1 fixes are live; round 2 is done and recorded with its caveats.
- 🧪 Tests: the live check above; no code changed after the suite run in PHR 120.
- 📁 Files: as listed above.
- 🔁 Next prompts: the Reflection from the learner's choices (T050), then the hand-off (T051).
- 🧠 Reflection: a "review only" rule in a prompt didn't stop the tool. The secret-free copy did.

## Evaluation notes (flywheel)

- Failure modes observed: Codex's Windows sandbox helper failed ("setup refresh had errors"), and
  its fallback tool was not sandboxed.
- Graders run and results (PASS/FAIL): Codex review PASS (no findings, low effort); live check PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): a deeper Codex run with `-c model_reasoning_effort=high`
  on the same secret-free copy, if the learner wants a stronger round 2.
