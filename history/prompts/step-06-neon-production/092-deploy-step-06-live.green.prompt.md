---
id: 092
title: Deploy step 06 live
stage: green
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-06", "implement", "deploy", "hyperdrive", "neon", "d1", "live-check", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-06-neon-production/wrangler.jsonc (the Hyperdrive configuration's ID in place of the placeholder)
 - step-06-neon-production/.env.live (new, git-ignored: the step-06 owner connection string, never printed)
 - step-06-neon-production/NOTES.md (the deploy, the live checks and the test account; two lines about the placeholder brought up to date)
 - specs/step-06-neon-production/tasks.md (T071, T072, T074, T075 and T076 marked done)
 - history/prompts/step-06-neon-production/092-deploy-step-06-live.green.prompt.md
tests:
 - D1 learn-mcp-step-06-auth --remote: 0001 and 0002 applied
 - db:migrate:live: 4 applied, 6 already applied, 0 errors; a second run 0 applied, 10 already applied, 0 errors
 - wrangler hyperdrive get: caching disabled, user stockroom_app, neondb, port 5432, direct host (not -pooler), no password shown
 - npm run typecheck after the ID change: clean
 - deploy: version ef26741c-9414-466a-a074-c12b1a1ef500, 4019.45 KiB (715.24 KiB gzip), startup 181 ms
 - live /mcp with no token: 401 with the resource_metadata pointer and scope "sales"; discovery names /api/auth
 - SC-010: step 01 lists greet and get_time, steps 02 and 03 their four notes tools, steps 04 and 05 answer 401
 - live account live.9bb9d44a@stockroom.test signed up and consented; the D1 query found "Live Check's company", the token's company
 - db:seed:live: 394, 400, 3, 5, 27, 32, 200 and 400 rows, as in step 05
 - first live calls through Hyperdrive: seven tools, two pages of 5 orders with none twice, the summary by month 1,035,625.00 from 200 orders
---

## Prompt

Haan, sab kar do (Recommended)

(The learner's answer to: "Step 06 ka local kaam mukammal hai (500 tests pass, 3 planted bugs
pakde gaye). Ab live ke liye cloud kaam baqi hai: sign-in database ki migrations aur secret, live
Neon branch par migrations, Hyperdrive banana, deploy, aur live test account ka data. Shuru
karun?")

## Response snapshot

- **T071**: the remote D1 migrations, then a new `BETTER_AUTH_SECRET` piped from `node` into
  `wrangler secret put`, never printed. Wrangler created the Worker to hold it.
- **T072**: `neonctl` wrote the `step-06` owner URL straight into the git-ignored `.env.live`,
  checked by its shape only. The live migrations applied `0007` to `0010`, and a second run
  applied none.
- **T074**: `db:connector:live` set the connector's password and created the Hyperdrive
  configuration `learn-mcp-step-06`, caching off, at the direct host. Its ID replaced the
  placeholder in `wrangler.jsonc`.
- **T075**: the deploy, the live 401 and discovery, and steps 01 to 05 still answering. Steps 01
  to 03 were listed through the MCP client, because a bare curl `tools/list` lacks the
  2026-07-28 `_meta` envelope and gets 400.
- **T076**: a made-up live account through the live sign-in pages, its company found read-only
  in D1, the seed's counts, and the first read-only calls through Hyperdrive.

## Outcome

- Impact: step 06 is live at https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp, on its own
  branch, through Hyperdrive, with the rules forced.
- Tests: every live check above passed. The first live call failed once to connect from this
  computer (a slow moment on its network), then passed.
- Files: listed above.
- Next prompts: ask before the client checks in claude.ai, Claude Desktop and ChatGPT (T077,
  T078), and before the owner's read-only queries on `step-06` (T079); then T080 and the polish.
- Reflection: the earlier steps' check needed the MCP client, not curl, because the 2026-07-28
  revision moved the protocol version and client details into every request.

## Evaluation notes (flywheel)

- Failure modes observed: a Python template written through a shell heredoc lost its `\n`
  escapes, so the generated script had broken strings until it was fixed by hand; one live fetch
  from this computer failed to connect.
- Graders run and results (PASS/FAIL): live 401 PASS; SC-010 PASS; migrations twice PASS;
  Hyperdrive settings PASS; seed counts PASS; first live calls PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): build generated scripts with the file tools, not
  through a shell heredoc, whenever they contain escape sequences.
