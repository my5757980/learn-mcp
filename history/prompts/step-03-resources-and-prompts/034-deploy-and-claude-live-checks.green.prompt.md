---
id: 034
title: Deploy step 03 and check it in claude.ai
stage: green
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["implement", "step-03", "deploy", "live-checks", "claude-ai", "resources", "prompts", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-03-resources-and-prompts/NOTES.md
 - step-03-resources-and-prompts/claude.png
 - step-03-resources-and-prompts/claude-prompt.png
 - specs/step-03-resources-and-prompts/tasks.md
 - history/prompts/step-03-resources-and-prompts/034-deploy-and-claude-live-checks.green.prompt.md
tests:
 - wrangler deploy of learn-mcp-step-03 (version dd87d98e-3b0d-4645-a4ea-5677778a9d9a), with the learner's approval
 - live MCP Inspector 2.17.0 CLI - tools/list, resources/templates/list, resources/list, resources/read, prompts/list, prompts/get (no tag, meeting); steps 01 and 02 still answer
 - live curl notification demo - acknowledgement plus notifications/resources/list_changed across separate HTTP requests
 - claude.ai attach - resources/list at connect, resources/read of note://note_2woq2jksmury2a2x, answer taken from the note
 - claude.ai prompt - prompts/get then tools/call list_notes and get_note, with no tag (4 notes) and tag meeting (2 notes)
---

## Prompt

Haan, deploy karo (Recommended)

Tool loaded.

Haan, jaari rakho (Recommended)

Tool loaded.

Tool loaded.

ChatGPT: "Haan, jodo (Recommended)"; Desktop: "Haan, main karunga (Recommended)"

(Continuing /sp.implement haaaa for step 03. The last answers approved adding the step 03 plugin
in ChatGPT (T035), and the learner said they would do the Claude Desktop check (T034) themselves.
The usage limit stopped the work at ChatGPT's Plugins "Add" menu, before anything was added. "Haan, deploy karo" ("yes, deploy") approved the one
deploy, T029. "Haan, jaari rakho" ("yes, carry on") approved driving the signed-in claude.ai
window with Playwright; the learner said they would not touch it meanwhile. "Tool loaded." came
after browser tools were reloaded.)

## Response snapshot

Did T029 to T033:

- **Deploy and live Inspector (T029–T031)**:
  - Deployed `learn-mcp-step-03` once, with approval.
  - Seeded four made-up demo notes through `create_note`.
  - The live Inspector checks all matched the contract, and steps 01 and 02 still answer.
  - The curl demo against the live URL also delivered the list-changed notifications.
- **claude.ai attach (T032)**:
  - Turned step 02's connector off (the same tool names) and added "Stockroom step 03" as a custom
    connector. claude.ai detected that it needs no sign-in.
  - The notes appear under "+", then **Plugins**, then **Files**, titled by account, kind and date.
  - Attached the Karachi Foods call note and asked "What did Ali ask for?". Claude answered from
    the note's text, and the tail showed `resources/read` of that note's address.
- **claude.ai prompt (T033)**:
  - "Summarize this week's notes" is under "+", then **Plugins**, not in the "/" menu.
  - Picking it opens a form with the optional Tag box, and the result is added as a text attachment.
  - With no tag, the summary covered all four notes, with their follow-up dates. With `meeting`, it
    covered only the two meeting notes.
  - The tail showed `prompts/get`, then `list_notes` and `get_note` calls.
  - Typing in the Tag box gave no suggestions, and claude.ai sent no `completion/complete`.
  - During each prompt run, claude.ai opened a `subscriptions/listen` stream for about 70 to 75 s.
- **Evidence and records**:
  - Saved `claude.png` (the Files menu and the answer) and `claude-prompt.png` (both prompt runs).
    Both are cropped, so they show no name or email.
  - Added "Live checks in claude.ai" to NOTES.md and marked T032 and T033 done.
- **Toggles**: step 02's connector stays off for now, because the learner's Claude Desktop check
  (T034) needs the same setup. It goes back on afterwards.

## Outcome

- ✅ Impact: Both new primitives work live in claude.ai. A rep can attach a note, and a manager can
  run the weekly summary, with and without the tag.
- 🧪 Tests: the live Inspector checks passed. Both claude.ai checks passed, each proven by its
  requests in the tail.
- 📁 Files: NOTES.md (the claude.ai results), claude.png, claude-prompt.png, tasks.md marks.
- 🔁 Next prompts: Claude Desktop by the learner (T034), then ChatGPT after the learner signs in
  (T035). After that, restore the connector toggles.
- 🧠 Reflection: claude.ai uses all three primitives, each in its own place. Resources are files
  to attach, prompts are plugin entries with a form, and tools are called by the model. It also
  listens for list changes, but it doesn't ask for argument suggestions.

## Evaluation notes (flywheel)

- Failure modes observed:
  - A Playwright navigation timed out once and left a blank page; navigating again fixed it.
  - The plugin menu had not loaded on one click, so the prompt entry wasn't found; retrying worked.
- Graders run and results (PASS/FAIL): live Inspector PASS; claude.ai attach PASS; claude.ai prompt
  (no tag, meeting) PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): check whether ChatGPT shows the notes or the prompt
  anywhere, or only the tools.
