---

description: "Task list for Step 01 Hello World, a minimal remote MCP server"
---

# Tasks: Step 01 Hello World, a Minimal Remote MCP Server

**Input**: Design documents from `specs/step-01-hello-world/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-tools.md, quickstart.md

**Tests**: Included, for two reasons:
- The spec requires an automated 20-concurrent-requests test (FR-009).
- The step README's Testing targets (Claude and ChatGPT) become live checks (constitution
  Principle V).

Tests are written first and must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to:
  - US1: greet from Claude (P1)
  - US2: greet from ChatGPT (P2)
  - US3: get_time and tool choice (P3)
- Paths are from the repo root. `step-01-hello-world/` is the project root, and every command runs
  inside it.

**Learner-only actions** (Claude never does these):
- signing in to Cloudflare, Claude and ChatGPT
- approving each deploy and any connector removal
- writing the reflection
- committing, tagging and pushing in GitHub Desktop

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create the step project with pinned versions. `step-01-hello-world/README.md` is
bootcamp-owned and is never edited.

- [X] T001 Create the folders `step-01-hello-world/src/tools/` and `step-01-hello-world/test/helpers/`
- [X] T002 Create `step-01-hello-world/package.json`:
  - name `learn-mcp-step-01`, `"private": true`, `"type": "module"`
  - scripts: `dev` = `wrangler dev`, `test` = `vitest run`, `deploy` = `wrangler deploy`,
    `typecheck` = `wrangler types && tsc`
  - exact versions from plan.md, with no `^`:
    - dependencies: `agents` 0.34.1, `@modelcontextprotocol/server` 2.4.0,
      `@modelcontextprotocol/core` 2.4.0, `zod` 4.6.7
    - devDependencies: `wrangler` 4.170.0, `typescript` 7.0.2, `@types/node` 26.6.11,
      `vitest` 5.1.2, `@cloudflare/vitest-plugin` 1.10.2, `@modelcontextprotocol/client` 2.4.0
- [X] T003 [P] Create `step-01-hello-world/wrangler.jsonc`:
  - `$schema`: `node_modules/wrangler/config-schema.json`
  - `name`: `learn-mcp-step-01`
  - `main`: `src/index.ts`
  - `compatibility_date`: today's UTC date from `date -u +%Y-%m-%d` (a local date ahead of UTC is
    rejected)
  - no `compatibility_flags` (so no `nodejs_compat`) and no `account_id`
- [X] T004 [P] Create `step-01-hello-world/tsconfig.json` per research R9:
  - `strict`, `noEmit`, `isolatedModules`
  - `module`: `ESNext`; `target` and `lib`: `ES2024`; `moduleResolution`: `bundler`
  - `types`: `["./worker-configuration.d.ts", "node"]`
  - `include`: `src`, `test` and `vitest.config.ts`
- [X] T005 [P] Create `step-01-hello-world/.dev.vars.example` with only a comment saying step 01 needs no variables (the real `.dev.vars` is git-ignored)
- [X] T006 Run `npm install` in `step-01-hello-world/` to create `package-lock.json`. If npm reports
  peer-dependency conflicts from `agents` (research R2), stop and report them with the smallest
  fix. Never use `--force` or `--legacy-peer-deps`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: A server that answers on `/mcp` with no tools yet, plus the test harness every story
uses.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T007 [P] Create `step-01-hello-world/vitest.config.ts` with `defineConfig` from
  `vitest/config` and `cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })` from
  `@cloudflare/vitest-plugin` (research R6)
- [X] T008 [P] Create `step-01-hello-world/src/server.ts`:
  - First read `.claude/skills/build-mcp-server/SKILL.md`, as step README prompt 1 asks. Where it
    shows `McpAgent`, SDK v1 or `initialize`, follow the step instead.
  - Export `createServer()`, which returns
    `new McpServer({ name: "learn-mcp-step-01", version: "1.0.0" })` from
    `@modelcontextprotocol/server`.
  - Add a short comment on why: a new server per request means no request's data can reach another.
- [X] T009 Create `step-01-hello-world/src/index.ts` (depends on T008):
  - At module level, `const handler = createMcpHandler(createServer)` from `agents/mcp/server`. It
    holds no request data.
  - A default export `{ fetch(request, env, ctx) }` that `satisfies ExportedHandler<Env>`, serves
    `/mcp` and returns 404 elsewhere.
  - First check the type definitions of `createMcpHandler` in `node_modules/agents`. If it has a
    route option that already limits it to `/mcp`, use that instead of routing by hand.
- [X] T010 [P] Create `step-01-hello-world/test/helpers/mcp-client.ts`:
  - Export `connectClient()`: an SDK v2 `Client` from `@modelcontextprotocol/client`, whose
    Streamable HTTP transport sends every request to `exports.default.fetch` from
    `cloudflare:workers` (URL `http://example.com/mcp`).
  - Confirm in the package's type definitions that the transport accepts a custom `fetch`.
  - If it doesn't, use research R6's fallback: raw JSON-RPC carrying `MCP-Protocol-Version`,
    `Mcp-Method`, `Mcp-Name` and the `_meta` envelope.
  - If `exports` is untyped in tests, add the plugin's types in a
    `step-01-hello-world/test/tsconfig.json` that extends the root one. Keep the root `types`
    exactly as the step README asks.
- [X] T011 Create `step-01-hello-world/test/smoke.test.ts` (depends on T007, T009 and T010):
  - `connectClient()` connects through `/mcp`, which proves the 2026-07-28 path works through
    `createMcpHandler`.
  - `exports.default.fetch("http://example.com/")` returns 404.
- [X] T012 Run `npm run typecheck` (it generates `step-01-hello-world/worker-configuration.d.ts`) and `npm test` in `step-01-hello-world/`. Both must pass.

**Checkpoint**: An empty server answers on `/mcp`, and the test harness works. User story work can
begin.

---

## Phase 3: User Story 1 - Greet a user from Claude (Priority: P1) 🎯 MVP

**Goal**: A `greet` tool that works from the live `/mcp` URL in Claude, proven stateless under 20
concurrent calls.

**Independent Test**: Add the live URL as a custom connector in Claude, ask "Please greet me, my
name is Ayesha" in a new chat, and confirm that `greet` was called and the reply contains "Ayesha".

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T013 [P] [US1] Create `step-01-hello-world/test/greet.test.ts` (FR-002, FR-004 to FR-006, SC-006):
  - "Ayesha" returns the text `Hello, Ayesha! Welcome to Stockroom.` and the `structuredContent`
    `{ name: "Ayesha", greeting: "Hello, Ayesha! Welcome to Stockroom." }`.
  - "یاسین" and "Zoë 🎉" come back unchanged, and a 100-character name succeeds.
  - Invalid names return `isError: true` with these messages:
    - `{}` and `""`: `A name is required`
    - `"   "`: `can't be only spaces`
    - 101 characters: `100 characters or fewer`
  - `tools/list` shows `greet` with the title `Greet someone`, `readOnlyHint: true`,
    `openWorldHint: false` and an output schema.

  Run the test and confirm it fails, because `greet` doesn't exist yet.
- [X] T014 [P] [US1] Create `step-01-hello-world/test/stateless.test.ts` (FR-009, SC-004):
  - Send 20 `greet` calls at once with `Promise.all`, named `user-01` to `user-20`. The names are
    zero-padded so that no name contains another.
  - Each result's `structuredContent.name` equals its own name, and its text equals
    `Hello, user-NN! Welcome to Stockroom.`

  Confirm the test fails before T015.

### Implementation for User Story 1

- [X] T015 [US1] Create `step-01-hello-world/src/tools/greet.ts` per contracts/mcp-tools.md and data-model.md:
  - `GreetInput` and `GreetOutput` as `z.object(...)`, with the Zod 4 `error` messages from the data
    model. A refine rejects whitespace-only names.
  - `registerGreet(server)`, which calls
    `server.registerTool("greet", { title, description, inputSchema, outputSchema, annotations }, handler)`.
  - The handler returns the text summary and the `structuredContent`, and keeps the name exactly as
    given (no trimming).
- [X] T016 [US1] Call `registerGreet(server)` inside `createServer()` in `step-01-hello-world/src/server.ts`
- [X] T017 [US1] Run `npm test` and `npm run typecheck` in `step-01-hello-world/`. The smoke, greet and stateless tests all pass.
- [X] T018 [US1] Inspector check of `step-01-hello-world/` (FR-010, research R7):
  - Run `npm run dev` in `step-01-hello-world/`, then run
    `npx @modelcontextprotocol/inspector@2.17.0` in CLI mode against `http://localhost:8787/mcp`.
  - List the tools, and check that `greet` is there.
  - Call `greet` with "Ayesha", then with `""`, which must return a clear error.
  - Keep the commands and results for `step-01-hello-world/NOTES.md`.
- [X] T019 [US1] Deploy `step-01-hello-world/`, only after the learner says yes:
  - The learner runs `npx wrangler login` and signs in.
  - Claude runs `npm run deploy` in `step-01-hello-world/` and records
    `https://learn-mcp-step-01.<subdomain>.workers.dev/mcp`.
  - If Wrangler asks for a `workers.dev` subdomain, the learner registers one, once, in the
    Cloudflare dashboard.
- [X] T020 [US1] Create `step-01-hello-world/NOTES.md`:
  - the live `/mcp` URL on the first line
  - then the "Done when" sentence from spec.md
  - then the headings Run, Test, Deploy, Inspector results, Client checks, and Reflection (left
    empty for the learner)
- [X] T021 [US1] Live check in Claude, with evidence saved as `step-01-hello-world/claude.png` (FR-011, SC-001, SC-005). First check Anthropic's current custom-connector docs, because step README prompt 7 warns that menus change. Then, with Playwright on claude.ai, after the learner signs in (Claude never types passwords):
  - With the learner's approval, remove an older custom connector if the Free plan's one-connector
    limit requires it.
  - Add the URL under Customize → Connectors, and note how long it takes until `greet` is listed
    (5 s or less).
  - In 3 fresh chats, ask to be greeted ("Ayesha", "یاسین" and one more). Confirm that `greet` was
    called and the exact name came back.
  - Save a cropped screenshot of a `greet` call as `step-01-hello-world/claude.png`, and record the
    results in `step-01-hello-world/NOTES.md`.

**Checkpoint (MVP)**: The live server greets from Claude. Stop here so the learner can read the
diff and commit.

---

## Phase 4: User Story 2 - Greet a user from ChatGPT (Priority: P2)

**Goal**: The same deployed `greet` works in ChatGPT. No new code is written.

**Independent Test**: Add the live URL in ChatGPT as a custom MCP server, call `greet` from a chat,
and confirm the reply contains the given name.

- [X] T022 [US2] Read OpenAI's current guide (https://developers.openai.com/api/docs/guides/custom-mcp-server, linked from the step README) for the ChatGPT Plugins steps and any plan requirement, and note them in `step-01-hello-world/NOTES.md`
- [X] T023 [US2] Live check in ChatGPT, with evidence saved as `step-01-hello-world/chatgpt.png` (FR-011, SC-002). With Playwright on chatgpt.com, after the learner signs in:
  - Add the deployed URL as a custom MCP server in ChatGPT Plugins (formerly developer mode).
  - In 3 chats, call `greet` with `@` ("Bilal" and two more), and confirm the exact name came back.
  - Save a cropped screenshot as `step-01-hello-world/chatgpt.png`, and record the results in
    `step-01-hello-world/NOTES.md`.

**Checkpoint**: Both clients greet through the same live URL.

---

## Phase 5: User Story 3 - Ask for the current time, and the model picks the right tool (Priority: P3)

**Goal**: A `get_time` tool with an optional IANA time zone (UTC by default), which the model picks
over `greet` for time questions.

**Independent Test**: In a connected client, ask "What time is it in Asia/Karachi?" and confirm
that `get_time` (not `greet`) was called and the time is within one minute of the real time there.

### Tests for User Story 3 (write first; they must fail) ⚠️

- [X] T024 [P] [US3] Create `step-01-hello-world/test/get-time.test.ts` (FR-003, FR-004, FR-006, SC-003, SC-006):
  - "Asia/Karachi": `timezone` is `Asia/Karachi`, `utcOffset` is `+05:00`, `iso` matches
    `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:00$` and is within 60 s of `Date.now()`, and the text
    names the zone.
  - No zone: `timezone` is `UTC`, `utcOffset` is `Z`, and `iso` ends in `Z`.
  - "Asia/Kolkata": assert only that `utcOffset` is `+05:30`, because its canonical name differs
    between ICU versions.
  - "Mars/Olympus": `isError: true`, and the text contains `Unknown time zone "Mars/Olympus"` and
    `Asia/Karachi`. This also proves that the SDK accepts an error result without
    `structuredContent` when an output schema is set (research R4).
  - `""` and a 65-character zone: `isError: true`.
  - `tools/list` shows `get_time` with the title `Get the current time`, `readOnlyHint: true` and
    `openWorldHint: false`.

  Confirm the test fails before T025.

### Implementation for User Story 3

- [X] T025 [US3] Create `step-01-hello-world/src/tools/get-time.ts` per contracts/mcp-tools.md and research R5:
  - `GetTimeInput` (an optional `timezone` of 1 to 64 characters) and `GetTimeOutput` (`timezone`,
    `iso`, `utcOffset`, `readable`), both as `z.object(...)`.
  - Build `iso` from
    `Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "longOffset" }).formatToParts(now)`.
    `GMT+05:00` becomes `+05:00`, and plain `GMT` becomes `Z`. Use `hourCycle: "h23"`, because
    `hour12: false` can print `24` at midnight.
  - Take `readable` from a second formatter with `dateStyle: "full", timeStyle: "long"`, and
    `timezone` from `resolvedOptions().timeZone`.
  - Catch the `RangeError` for an unknown zone, and return `isError: true` with the text: Unknown
    time zone "<value>". Use an IANA name such as "Asia/Karachi" or "UTC".
  - Export `registerGetTime(server)`, with the contract's title, description and annotations.
- [X] T026 [US3] Call `registerGetTime(server)` inside `createServer()` in `step-01-hello-world/src/server.ts`
- [X] T027 [US3] Run `npm test` and `npm run typecheck` in `step-01-hello-world/`. Every test passes.
- [X] T028 [US3] Inspector check for `get_time` (FR-010): list the tools (both are present), then call `get_time` with "Asia/Karachi", with no zone, and with "Mars/Olympus". Add the results to `step-01-hello-world/NOTES.md`.
- [X] T029 [US3] (Skipped under the one-deploy option: get_time shipped in the first deploy.) Redeploy, only after the learner says yes: run `npm run deploy` in `step-01-hello-world/`. The URL stays the same.
- [X] T030 [US3] Live tool-choice check, with results in `step-01-hello-world/NOTES.md` (SC-003), using Playwright in Claude and once in ChatGPT:
  - Start a new chat. Reconnect the connector if `get_time` isn't listed yet.
  - Ask 3 time questions that name a zone. Confirm that `get_time` (not `greet`) is called and the
    time is within one minute.
  - Ask once with no zone; the answer must state UTC.
  - Ask once "say hi to Sara and tell me the time"; both tools must work.
  - Record the results in `step-01-hello-world/NOTES.md`.

**Checkpoint**: All three stories work, both locally and live.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Contract proof, the README's explanation, a secret check and the end-of-step review.

- [X] T031 [P] Create `step-01-hello-world/test/contract.test.ts`. It checks that `tools/list` returns exactly `greet` and `get_time`, and that their input and output schemas (required fields, `minLength`, `maxLength`) and annotations match contracts/mcp-tools.md.
- [X] T032 [P] Answer step README prompt 5 (why the `McpServer` must not live at module level) in a short "why" comment in `step-01-hello-world/src/index.ts` and a paragraph in `step-01-hello-world/NOTES.md`
- [X] T033 Secret and scope check in `step-01-hello-world/` (FR-012, SC-007, gate G1):
  - `git status` shows no `.dev.vars`, `.wrangler/` or `node_modules/`.
  - A search for tokens, keys and account IDs finds nothing.
  - Only `.dev.vars.example` holds config.
  - `git status` shows no bootcamp-owned file changed.
- [X] T034 Run the quickstart.md flow from a clean `npm ci` in `step-01-hello-world/` (typecheck, tests, then dev with the Inspector). Fix any drift between `specs/step-01-hello-world/quickstart.md` and the code.
- [X] T035 Finish `step-01-hello-world/NOTES.md` (FR-013):
  - the URL on the first line
  - the "Done when" sentence, answered yes or no with evidence
  - the run, test and deploy commands
  - the Inspector and client results
  - a Reflection section with the three prompts (what I learned, what was hard and how I got past
    it, what I will learn next on my own), left for the learner to write in their own words
- [X] T036 End-of-step review of `step-01-hello-world/` (constitution V, `docs/panaversity-ai-method.md`):
  - Run the tests and the README's submission checklist.
  - Grade three areas out of 10 with evidence, and improve toward 9.5 in at most 3 rounds. A failed
    test outweighs any grade.
  - Step 01 is not a milestone, so no second-AI review or defence video is needed.
- [X] T037 Hand-off to the learner (Claude never commits). In `step-01-hello-world/`, the learner:
  - syncs the fork
  - reads the diff in GitHub Desktop
  - writes the reflection in `step-01-hello-world/NOTES.md`
  - commits, tags `step-01-done` and pushes origin
  - keeps the `learn-mcp-step-01` Worker live until it is graded

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Starts immediately. T006 needs T002 to T005.
- **Foundational (Phase 2)**: Needs Setup, and blocks every story.
- **US1 (Phase 3)**: Needs Foundational.
- **US2 (Phase 4)**: Needs US1's deploy (T019) and `greet`. It adds no code, only a second client.
- **US3 (Phase 5)**: Its code (T024 to T028) needs only Foundational. Its redeploy and live check
  (T029, T030) need US1's deploy (T019).
- **Polish (Phase 6)**: Needs every story. T037 comes last.

### Within Each Story

- Tests come first, and they must fail: T013 and T014 before T015, and T024 before T025.
- The order is: tool file, registration in `src/server.ts`, passing tests, Inspector, deploy, live
  check.
- T016 and T026 both edit `src/server.ts`, so they never run at the same time.

### Parallel Opportunities

- Setup: T003, T004 and T005.
- Foundational: T007, T008 and T010. T009 waits for T008, and T011 waits for T007, T009 and T010.
- US1: T013 and T014.
- US3's code (T024, T025, T027, T028) can run alongside US1's or US2's live checks, because it
  touches different files. Only T026 has to wait until T016 is done.
- Polish: T031 and T032.

---

## Parallel Example: User Story 1

```text
# Write both US1 tests together (different files):
Task: "Create step-01-hello-world/test/greet.test.ts"        (T013)
Task: "Create step-01-hello-world/test/stateless.test.ts"    (T014)
```

## Parallel Example: User Story 3 alongside User Story 2

```text
# While the learner signs in to ChatGPT for T023:
Task: "Create step-01-hello-world/test/get-time.test.ts"     (T024)
Task: "Create step-01-hello-world/src/tools/get-time.ts"     (T025, after T024 fails)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): `greet`, its tests, the Inspector check, the deploy, and the Claude check.
3. **Stop and validate**: The live URL greets from Claude. The learner reads the diff and commits.

### Incremental Delivery

1. US1: live in Claude (the MVP).
2. US2: the same server in ChatGPT, with no redeploy.
3. US3: `get_time` and one redeploy, with tool choice checked in both clients.
4. Polish: the contract test, NOTES.md and the end-of-step review. Then the learner tags
   `step-01-done`.

### One-Deploy Option

Each deploy needs the learner's approval. To approve only once, do T024 to T028 before T019 and
skip T029. The stories are still checked in the same order.

---

## Notes

- [P] tasks touch different files and depend on no unfinished task.
- [USn] labels trace each task to its story in spec.md.
- Stop after each logical group, so the learner can read the diff and commit in GitHub Desktop
  (Claude never commits).
- Learner-only:
  - the approvals and `wrangler login` in T019 and T029
  - the sign-ins and the connector-removal approval in T021, T023 and T030
  - the reflection in T035
  - all of T037
- Avoid editing `step-01-hello-world/README.md`, keeping anything in module scope except the
  handler, and committing `.dev.vars`.
