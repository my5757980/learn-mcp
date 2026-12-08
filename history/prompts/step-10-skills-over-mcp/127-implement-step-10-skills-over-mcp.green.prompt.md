---
id: 127
title: Implement step 10 skills over MCP
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-10-skills-over-mcp
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-10", "skills-over-mcp", "skills", "playbook", "tdd"]
links:
  spec: specs/step-10-skills-over-mcp/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-10-skills-over-mcp/ (copy of step 09, 204 files)
 - step-10-skills-over-mcp/wrangler.jsonc
 - step-10-skills-over-mcp/package.json
 - step-10-skills-over-mcp/.gitignore
 - step-10-skills-over-mcp/vitest.config.ts
 - step-10-skills-over-mcp/vitest.widgets.config.ts
 - step-10-skills-over-mcp/scripts/skill-files.ts
 - step-10-skills-over-mcp/scripts/build-skills.ts
 - step-10-skills-over-mcp/db/migrations/0015_company_playbooks.sql
 - step-10-skills-over-mcp/src/server.ts
 - step-10-skills-over-mcp/src/skills/addresses.ts
 - step-10-skills-over-mcp/src/skills/source.ts
 - step-10-skills-over-mcp/src/skills/company-playbook.ts
 - step-10-skills-over-mcp/src/skills/monthly-sales-review/SKILL.md
 - step-10-skills-over-mcp/src/tenancy/playbook.ts
 - step-10-skills-over-mcp/src/tenancy/settings.ts
 - step-10-skills-over-mcp/src/sales/schema-info.ts
 - step-10-skills-over-mcp/src/tools/update-company-playbook.ts
 - step-10-skills-over-mcp/test/capabilities.test.ts
 - step-10-skills-over-mcp/test/build/skills-build.test.ts
 - step-10-skills-over-mcp/test/skills/shared-skill.test.ts
 - step-10-skills-over-mcp/test/skills/company-playbook.test.ts
 - step-10-skills-over-mcp/test/update-company-playbook.test.ts
 - step-10-skills-over-mcp/test/fixtures/playbooks.ts
 - step-10-skills-over-mcp/test/fixtures/hostile-playbook.ts
 - step-10-skills-over-mcp/test/global-setup.ts
 - step-10-skills-over-mcp/test/helpers/company-tables.ts
 - step-10-skills-over-mcp/test/helpers/tool-arguments.ts
 - step-10-skills-over-mcp/test/connector-role.test.ts
 - step-10-skills-over-mcp/test/contract.test.ts
 - step-10-skills-over-mcp/test/strict-inputs.test.ts
 - step-10-skills-over-mcp/test/widget-resources.test.ts
 - step-10-skills-over-mcp/test/tenancy/cross-tenant.test.ts
 - .github/workflows/step-10-skills.yml
 - specs/step-10-skills-over-mcp/tasks.md
 - specs/step-10-skills-over-mcp/research.md
 - specs/step-10-skills-over-mcp/data-model.md
 - specs/step-10-skills-over-mcp/contracts/mcp-skills.md
 - specs/step-10-skills-over-mcp/contracts/mcp-tools.md
 - specs/step-10-skills-over-mcp/plan.md
 - step-10-skills-over-mcp/src/tenancy/playbook.ts (review round 1)
 - step-10-skills-over-mcp/src/sales/db.ts (review round 1)
 - step-10-skills-over-mcp/NOTES.md
 - step-10-skills-over-mcp/claude.png
 - step-10-skills-over-mcp/claude-playbook.png
 - step-10-skills-over-mcp/chatgpt.png
tests:
 - Step 09's 57 Workers test files and 10 screens' files in the copy (T005)
 - Failing first, then passing, for T007 to T024 (logs kept in the session scratchpad)
 - npm run typecheck (passes after T021)
 - The whole local suite after review round 1: 60 Workers files (880 tests), 11 Node files (121
   tests) and the type check, all passing
 - Live, scripted (T034): SkillsClient as all four made-up people, every check passing
 - Live, in claude.ai and ChatGPT (T035), proved with wrangler tail
---

## Prompt

Start with Phase 1 (T001 to T005: copy step 09 per AGENTS.md "Copying a step", install, local secrets, all step 09 tests green) and Phase 2. Cloud resources, secrets in Cloudflare and the deploy wait for the learner's yes (T028).

(Run by Claude as part of the learner's "haaaa" to start step 10, after /sp.tasks. Later messages in
the same session: "continue", after a machine restart; and, after the first test run was stopped
for low memory: "haaaa ab shuruu  wo walaaa band kar diaaa haiiii jaldiee karoo continueeee". After the
T028 question: "tum poch kiaa rahayy ho mujsayy samjaa nahiii mayyyy", answered by asking again in
plainer words. Then: "haaa to ya bhii pochnayy ki batt haii jaldiee karoo rukayy kue hoo kaam
continue rakhooooo" (the yes for the live setup). After the Neon branch limit and a test run stopped
for low memory: "yaaa dusaraa project to alreadyy band hii haiiii or agar tum koo memoryy ka kitna
masla ho rahaa hai bar bar to phlay c drive jo red hogayii haii us mayyy tum khud jitna ho saktayyy
jo bekar or fazool files haiiii un ko delete karoo space banoooo yaad rahayy galtii say bhiii kuch
bhiii importat delete mat karnaaa sirf fazool or bekar or phir kaam continuee karoo or jo ya tum
step 2 neon ka kuch delete ka bol rahayy ho ya jo bhii karna haii ya bhi tum khud hi kar loooo
jaldie karoooo". After a context reset and a model change: "continue". Asked whether a second AI
(Codex) should review the code, read-only, the learner chose "Haan, check karwao (Recommended)".)

## Response snapshot

- **Phase 1 (T001 to T005).** Copied step 09 into `step-10-skills-over-mcp/` (204 files, test
  port 54334), installed, wrote the local secret files without printing a value. Every step 09
  test passes in the copy; the only failures were the four lines already changed for step 10.
  A first run was stopped for low memory; it ran again in shards once the learner had closed
  another project's dev server.
- **Phase 2 (T006 to T010).** Checked the SDK 2.4.0 skills API and recorded the differences
  (research, "Changed while building"). Added the `build:skills` script and its test, and attached
  the SDK's `SkillsExtension` in `createServer`, with every answer cached `private`.
- **Phase 3 (T011, T012).** The shared `monthly-sales-review` skill is listed, served and verified
  for a member and an admin of both tiers, byte for byte the same.
- **Phase 4 (T013 to T018).** Migration 0015 adds the two playbook tables under forced row-level
  security. The `company-playbook` skill is built per request from the caller's company's own
  database. The cross-tenant suite proves no company can list, get or read another's playbook by
  any address, in either tier, and that a database outage leaves only the shared skill, with
  -32603 for the playbook.
- **Phase 5 (T019 to T021).** `update_company_playbook` lets an admin save the four parts, with the
  item rules of research R9, and refuses members, demoted admins and extra fields.
- **Phases 6 to 8 (T022 to T027).** Hostile samples (instructions, quotes, backslashes, headings,
  `---`, `</skill>`, markup, emoji, Urdu with a zero-width non-joiner) stay quoted under their own
  heading through the tool, the database and the skill; a run with weakened quoting showed the
  test catches it. The digest stays the same until the content changes. No tool description held
  a multi-tool procedure, so none changed.
- **T036.** `.github/workflows/step-10-skills.yml`, from step 09's.
- **Found on the way.** Three more places list every company table (connector role test, global
  setup, describe_schema's row counts). The Write tool saved two `\u` escapes as raw invisible
  characters, which broke a test file; they are escapes again, and a scan now checks for them.

- **Review round 1 (T038).** A second Claude agent, read-only, found no cross-tenant leak. Fixed,
  each test first: the answer quotes old and new list entries; an advisory lock per company
  serializes saves; read transactions run at REPEATABLE READ; every bidirectional control and the
  tag characters are refused.
- **Live (T028 to T035).** With the learner's yes: Neon branch `step-10` (after deleting
  `step-06-dev` at the learner's request, for the 10-branch limit), D1, KV, two Hyperdrive
  configurations, the secret and the deploy (version ad7b55aa). The scripted check passed for all
  four made-up people. In claude.ai both skills were listed and loaded on their own, the playbook
  was changed by the admin and refused for the member. ChatGPT said "Skills aren't available for
  this account" and made no skills call; its tools worked, and its memory carried Saffron's target
  into the shared member's chat with no server call (recorded as a client-side limit).
- **T037.** NOTES.md, with the live URL, the results, the support status dated 2026-12-08, the
  screenshots, and places for the defence link and the learner's Reflection.

- **Review round 2 (T039).** With the learner's yes, Codex CLI (gpt-6-luna, high reasoning effort).
  The first run, from a folder copy, couldn't start its sandbox here; it then tried a computer-use
  tool, which read the list of installed apps and was refused Cursor and File Explorer, so it read
  no file. The second run, from an empty folder with every tool off and 31 files on stdin, found
  one low point: the table doesn't keep positions gap-free; the save does. Answered with a
  data-model note and a pinning test (34 tests in that file pass), with no code change.
- **T040 and T041.** No server code changed after the deploy, so no redeploy; the type check
  passes. The live check's and round 2's notes are in research.md, plan.md and data-model.md.
- **T044's scan.** 244 files to commit: no secret, private detail, empty file or stray hidden
  character (the one U+2028 is step 09's test data, on purpose).

## Outcome

- ✅ Impact: every task from T001 to T041 is done; the Reflection and the hand-off follow in PHR 128.
  Skills work live in claude.ai; ChatGPT has no skills on this account, and its tools work.
- 🧪 Tests: each new test failed first where the code didn't exist yet, then passed. The whole
  suite passed on the deployed code; after round 2 one test was added, and its file passes.
- 📁 Files: as listed above.
- 🔁 Next prompts: the learner's Reflection picks and the hand-off (PHR 128), then the defence video.
- 🧠 Reflection: build hard-to-see characters from code points, and scan new files for them.
