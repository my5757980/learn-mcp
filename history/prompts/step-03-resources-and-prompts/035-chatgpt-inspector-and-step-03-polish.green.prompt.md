---
id: 035
title: ChatGPT, Inspector and step 03 polish
stage: green
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["implement", "step-03", "live-checks", "chatgpt", "inspector", "notes", "review", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-03-resources-and-prompts/NOTES.md
 - step-03-resources-and-prompts/chatgpt.png
 - step-03-resources-and-prompts/inspector-resources.png
 - step-03-resources-and-prompts/inspector-prompt.png
 - specs/step-03-resources-and-prompts/tasks.md
 - specs/step-03-resources-and-prompts/quickstart.md
 - history/prompts/step-03-resources-and-prompts/035-chatgpt-inspector-and-step-03-polish.green.prompt.md
tests:
 - ChatGPT live (openai-mcp/1.0.0) - server/discover and tools/list at connect, tools/call list_notes for a Karachi Foods question; no resources/list or prompts/list
 - MCP Inspector 2.17.0 web app, live - resources list and read of the Karachi Foods call note (first read "fetch failed", next two OK), completion/complete suggested "meeting", prompts/get summarize_notes with tag=meeting
 - clean npm ci, npm run typecheck, npm test - 109 of 109 tests passed in 11 files
 - local MCP Inspector CLI checks against wrangler dev - all nine matched, including the not-found and tag errors
 - secret and scope check - no tokens, keys, account IDs or emails; no bootcamp-owned file changed
---

## Prompt

continue

(Sent after a session restart, to carry on with /sp.implement haaaa for step 03. Before the
restart, the learner had approved adding the step 03 plugin in ChatGPT ("Haan, jodo") and said they
would do the Claude Desktop check (T034) themselves ("Haan, main karunga").)

## Response snapshot

Did T035, T036 and T038 to T045:

- **ChatGPT (T035)**:
  - Added "Stockroom step 03" as a custom MCP server with no authentication, created as a plugin.
  - ChatGPT asked only for `server/discover` and `tools/list`. It showed no notes to attach and no
    prompt anywhere, but answered a Karachi Foods question with `list_notes`.
  - Saved `chatgpt.png` (cropped) and recorded the results in NOTES.md.
- **Inspector web app (T036)**, needed because ChatGPT showed neither:
  - Listed the four note resources and the template, and read the Karachi Foods call note.
  - The tag box suggested `meeting`, and `summarize_notes` with `tag=meeting` returned its message.
  - Saved `inspector-resources.png` and `inspector-prompt.png`, then stopped only the Inspector
    processes this task started.
- **README answers (T038 to T041)** in NOTES.md:
  - prompt 3: why the notification reaches only listeners on the same handler, and the curl demo
    with its real output
  - prompt 4: why prompts are rarely used, and how a skill over MCP differs, quoting step 10's
    README
  - prompt 5: each feature as a tool, a resource or a prompt
  - prompt 6: how to use each client, from what the live checks showed
- **Checks (T042, T043)**:
  - The secret and scope check passed.
  - A clean `npm ci`, the typecheck, 109 tests and the local Inspector checks all passed.
  - The quickstart now matches what claude.ai really showed: the connector toggles and the notes
    are under "+", then Plugins, and the custom connector is added on the Plugins page.
- **NOTES.md and review (T044, T045)**:
  - Answered "Done when" with yes.
  - Added the run, test and deploy commands, the test counts, the local checks, the screenshots
    list, the known limits and the review grades (Correctness, Security and Clarity, 9.5 each).
  - Left the Reflection's three prompts for the learner.
- **Still open**: T034 (Claude Desktop, by the learner) and T046 (the learner commits and tags).

## Outcome

- ✅ Impact: Step 03 is ready for the learner's Desktop check, reflection and commit. Every README
  prompt is answered in NOTES.md with live evidence.
- 🧪 Tests: 109 of 109 pass after a clean install. The local and live Inspector checks passed. The
  ChatGPT and Inspector web app checks passed, with their limits recorded.
- 📁 Files: NOTES.md, three new screenshots, tasks.md marks and quickstart fixes.
- 🔁 Next prompts: the learner's Claude Desktop result (T034). Then restore the claude.ai connector
  toggles, delete the Playwright files outside the repo, and hand off (T046).
- 🧠 Reflection: The same server looks different in each client. claude.ai uses all three
  primitives, ChatGPT only the tools, and the Inspector everything, including tag suggestions. So
  the tools stay the one path that works everywhere.

## Evaluation notes (flywheel)

- Failure modes observed:
  - The network on this computer was unstable: one Inspector read failed after about 11 seconds,
    and the `wrangler tail` stream dropped.
  - Waiting for the prompt result timed out once, but the screenshot showed it had arrived.
  - Searching the large session log needed `grep -a`, because grep had stopped at binary content.
- Graders run and results (PASS/FAIL): ChatGPT tools PASS (resources and prompts not shown);
  Inspector web app PASS; clean install and 109 tests PASS; local Inspector PASS; secret check PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): check whether Claude Desktop shows the notes and the
  prompt in the same "+" menu as claude.ai.
