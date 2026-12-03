---
id: 039
title: Claude Desktop partial check and restore
stage: green
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["implement", "step-03", "claude-desktop", "live-checks", "connectors", "cleanup", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-03-resources-and-prompts/NOTES.md
 - specs/step-03-resources-and-prompts/tasks.md
 - history/prompts/step-03-resources-and-prompts/039-claude-desktop-partial-check-and-restore.green.prompt.md
tests:
 - Claude for Windows 1.24012.11.0 - Connectors switches match claude.ai; Plugins lists Files and summarize_notes; opening Files sent resources/templates/list (16:13:55 UTC in wrangler tail); attach and prompt run not finished
 - claude.ai connector switches restored - before step 02 off and step 03 on, after step 02 on and step 03 off (read from aria-checked)
---

## Prompt

haaaa jar rahaooo naaaa jaldeee arooo

Tool loaded.

(Roman Urdu: "yes, carry on, do it quickly", the answer to "continue the Desktop check or skip
it?". "Tool loaded." came after the browser tools were loaded.)

## Response snapshot

- **Claude Desktop (T034)**, driven with the scratchpad helper while `wrangler tail` ran:
  - The window had closed to the tray after the session restart, so Claude reopened it.
  - "+", then **Plugins**, then **Connectors** showed the same switches as claude.ai: step 01
    and step 03 on, step 02 off.
  - **Plugins** lists **Files** and "Summarize this week's notes". Opening **Files** sent
    `resources/templates/list` at 16:13:55 UTC.
  - Not finished: the terminal kept taking the focus, one click opened an artifact card (nothing
    changed), and then the window stayed blank for over a minute on the slow connection. The
    helper now brings Desktop to the front before every click and refuses to type when Desktop
    isn't the front window.
  - Recorded the partial result in NOTES.md, updated the review row, and marked T034 with a note.
- **Restore**: in claude.ai, through Playwright, turned step 02's connector back on and step 03's
  off. The switches are shared with Desktop.
- **Cleanup**: stopped the leftover `wrangler tail` process tree this task started, and deleted
  this step's 77 Playwright screenshots and snapshots outside the repo.

## Outcome

- ✅ Impact: Every task Claude can do in step 03 is done. Only the learner's hand-off (T046) is
  left: the reflection, commit, tag, push and form.
- 🧪 Tests: Desktop partly checked; the connector switches were read back after the restore.
- 📁 Files: NOTES.md (the Desktop result), tasks.md (the T034 mark), this record.
- 🔁 Next prompts: the learner writes the reflection, then commits, tags `step-03-done` and pushes
  in GitHub Desktop.
- 🧠 Reflection: Driving a desktop app from the terminal fights the terminal for focus. The
  front-window check makes it safe, but a slow connection still stops it, so claude.ai remains
  the main proof.

## Evaluation notes (flywheel)

- Failure modes observed:
  - The terminal took the focus during long tool calls.
  - A click landed on an artifact card.
  - Claude Desktop stayed blank on the slow connection.
  - The stopped tail left a node process tree running until it was killed by PID.
- Graders run and results (PASS/FAIL): Desktop menus PASS; Desktop attach and prompt run not
  finished; connector restore PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): in a later step, run the Desktop check by hand in two
  minutes, or keep each automated call under 6 seconds.
