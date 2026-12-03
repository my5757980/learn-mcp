---

description: "Task list for Step 03 Resources and Prompts, notes to attach and a ready-made summary"
---

# Tasks: Step 03 Resources and Prompts, Notes to Attach and a Ready-Made Summary

**Input**: Design documents from `specs/step-03-resources-and-prompts/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-resources-and-prompts.md, quickstart.md

**Tests**: Included, for three reasons:
- The spec's success criteria need automated tests:
  - SC-001: 0, 1, 25 and 60 notes
  - SC-003: a fixed clock for the prompt's window
  - SC-004: a notification within 2 s
  - SC-006: step 02's tool tests still pass
- Constitution Principle V maps every requirement to a check.
- The README's Testing targets become live checks in Claude and ChatGPT, with the MCP Inspector as
  the fallback.

Tests are written first and must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to:
  - US1: attach a note to a chat in Claude (P1)
  - US2: a manager runs the weekly summary prompt (P2)
  - US3: clients hear when the list of notes changes (P3)
  - US4: the same server in ChatGPT, with the Inspector as a fallback (P4)
- Paths are from the repo root. `step-03-resources-and-prompts/` is the project root, and every
  command runs inside it.
- The exact texts (titles, descriptions, messages, the prompt text) are in
  `specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md`, called "the
  contract" below.

**Learner-only actions** (Claude never does these):
- signing in to Cloudflare (`npx wrangler login`, if the token has expired), Claude and ChatGPT
- approving the KV namespace, the deploy and any connector removal
- the Claude Desktop check
- writing the reflection
- committing, tagging and pushing in GitHub Desktop

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Copy step 02 into the step folder, following AGENTS.md "Copying a step" (README
prompt 1), and give it its own Worker name and KV namespace.
`step-03-resources-and-prompts/README.md` is bootcamp-owned and is never edited.

- [X] T001 Show the learner the copy plan for `step-03-resources-and-prompts/` before creating anything (research R13):
  - **Copy** from `step-02-tool-design/`:
    - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`
      and `.dev.vars.example`
    - `src/`, except `src/tools/bad-notes-tool.ts`
    - `test/`, except `test/bad-vs-good.test.ts`
  - **Skip**:
    - `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/` and `.dev.vars`
    - `worker-configuration.d.ts`, which is regenerated
    - `tool-design-comparison.md`, `claude.png` and `chatgpt.png`
  - **Rename**: `learn-mcp-step-02` to `learn-mcp-step-03`, and the test client to `step-03-tests`
  - **Create**: the KV namespace `learn-mcp-step-03-notes`
  - **By hand**:
    - approving the namespace, and `npx wrangler login` if the token has expired
    - signing in to Claude and ChatGPT later
    - knowing that step 02's connector is switched off during the step 03 tests, because the tool
      names are the same
- [X] T002 Copy the files listed in T001 from `step-02-tool-design/` into `step-03-resources-and-prompts/`, without touching `step-03-resources-and-prompts/README.md`.
- [X] T003 Rename the step everywhere in `step-03-resources-and-prompts/`:
  - `package.json`: name `learn-mcp-step-03`, and the description "Step 03: Stockroom account notes as MCP resources (note://{id}), a summarize_notes prompt and list-changed notifications, on Cloudflare Workers"
  - both name fields in `package-lock.json`
  - `wrangler.jsonc`: name `learn-mcp-step-03`, and the comment naming `learn-mcp-step-03-notes`
  - `src/server.ts`: server name `learn-mcp-step-03`
  - `test/helpers/mcp-client.ts`: client name `step-03-tests`

  Then search the folder for `step-02` and `step 02`, and fix every mention that means "this
  step", comments included. Leave the step 02 KV id in place until T006.
- [X] T004 Set `compatibility_date` in `step-03-resources-and-prompts/wrangler.jsonc` to today's UTC date from `date -u +%Y-%m-%d`. Keep no `compatibility_flags` and no `account_id`.
- [X] T005 Run `npm install`, then `npm run typecheck` and `npm test`, in `step-03-resources-and-prompts/`.
  - Every copied step 02 test must pass before anything changes (SC-006 baseline). Tests use local
    KV, never the real namespace.
  - Never use `--force` or `--legacy-peer-deps`.
- [X] T006 Create the KV namespace (README prompt 3 needs storage of its own; FR-015):
  - Announce it and wait for the learner's yes.
  - Run `npx wrangler kv namespace create learn-mcp-step-03-notes` in
    `step-03-resources-and-prompts/`.
  - Replace the copied id under `kv_namespaces` (binding `NOTES`) in
    `step-03-resources-and-prompts/wrangler.jsonc` with the printed id.
  - Never print the OAuth token.
- [X] T007 Run `npm run typecheck` in `step-03-resources-and-prompts/`.
  - Confirm that `worker-configuration.d.ts` declares `NOTES: KVNamespace`.
  - Confirm that a search of `step-03-resources-and-prompts/` (excluding `node_modules/`) finds
    step 02's namespace id nowhere.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Answer README prompt 2, add the test seeding helper, and make the server declare
only what it delivers (research R3).

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T008 Answer README prompt 2, before any code changes:
  - Read `.claude/skills/build-mcp-server/references/resources-and-prompts.md` and the MCP
    resources and prompts pages linked in the README. Where the skill shows `McpAgent`, SDK v1 or
    `initialize`, follow the step instead.
  - Create `step-03-resources-and-prompts/NOTES.md`:
    - line 1: a placeholder for the live `/mcp` URL
    - the spec's "Done when" sentence, still unanswered
    - a section "The three MCP primitives and who controls each": the model picks tools, the app
      or user picks resources, the user picks prompts
    - a short "Plan for this step" that links `specs/step-03-resources-and-prompts/plan.md`
- [X] T009 [P] Add `seedNotes(notes: NewNote[])` to `step-03-resources-and-prompts/test/helpers/notes.ts`:
  - It saves each note through `saveNote` from `src/notes/store.ts`, with `pause()` between saves
    so that creation times differ.
  - It returns the saved notes, newest first.
  - It is much faster than 60 tool calls (research R12).
- [X] T010 [P] Extend `step-03-resources-and-prompts/test/contract.test.ts` with a capabilities test (research R3):
  - It checks the server capabilities in the modern era: `tools.listChanged` is `false`,
    `prompts.listChanged` is `false`, and `resources.listChanged` is `true`.
  - If the modern client exposes no capabilities, it checks them in the legacy era instead.
  - It must fail now.
- [X] T011 Build `McpServer` in `step-03-resources-and-prompts/src/server.ts` with `{ capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: true } } }`, and a why-comment: the tool and prompt lists never change at run time, and the listen router honors only what is declared (R3).
- [X] T012 Run `npm run typecheck` and `npm test` in `step-03-resources-and-prompts/`. Every step 02 test passes, and so does the capabilities test.

**Checkpoint**: The step 02 server runs as `learn-mcp-step-03`, with honest capabilities and its
own storage.

---

## Phase 3: User Story 1 - Attach a note to a chat in Claude (Priority: P1) 🎯 MVP

**Goal**: Every saved note is a read-only resource at `note://<id>`, under the template
`note://{id}`. The list is paged at 50, newest first, and reading a note returns its text.

**Independent Test**: Against the local `/mcp`, the Inspector lists the template and the notes,
and reading a listed address returns the note's text exactly. Live, a note can be attached in
Claude (T032).

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T013 [P] [US1] Create `step-03-resources-and-prompts/test/resources.test.ts`. It covers FR-002 to FR-006, SC-001 and SC-005, with the contract's texts. Each test starts with `clearNotes()`, and list calls pass `{ cacheMode: "bypass" }`, so the client never serves a cached page.
  - **Templates**: `listResourceTemplates()` returns exactly one: name `note`, `uriTemplate`
    `note://{id}`, and the contract's title, description and `mimeType: "text/plain"`.
  - **0 notes**: the resources are `[]`, with no `nextCursor`.
  - **1 note**: the entry is
    `{ uri: "note://<id>", name: "<id>", title: "<account> (<kind>, <YYYY-MM-DD>)", description: <preview>, mimeType: "text/plain" }`.
    A 300-character text gives a description of at most 120 characters, ending in `…`.
  - **25 notes**: one page, with no `nextCursor`. `createdAt` doesn't increase down the page, and
    every ID appears once.
  - **60 notes**: page 1 has 50 notes and a `nextCursor`. Page 2, fetched with that cursor, has 10
    and no `nextCursor`. Together they hold all 60 IDs, each exactly once.
  - **Read**: `readResource({ uri })` returns one item with the canonical URI,
    `mimeType: "text/plain"` and the exact text. A note with the account "کراچی فوڈز" and Urdu text
    plus emoji comes back unchanged.
  - **Errors**:
    - an unknown, well-formed ID gives `-32602`, `data.uri`, and the contract's "No saved note has
      the address …" message
    - `note://abc` gives the "… is not a note address …" message
    - `note://` and `file:///etc/passwd` give the SDK's `Resource not found: <uri>`
    - a deleted note gives not found
    - the cursor `"abc"` gives `-32602` with "That page marker is not valid. …"
  - **Legacy era**: list and read work for a 2025-era client too.

### Implementation for User Story 1

- [X] T014 [US1] Create `step-03-resources-and-prompts/src/resources/note-resources.ts`, per the contract and research R4 and R5:
  - `toNoteResource(preview)` builds `{ uri, name, title, description, mimeType }` from list
    metadata only.
  - `quoteAddress(uri)` cuts the address to 120 characters, ending in `…` when cut, then quotes it
    with `JSON.stringify`.
  - `readNote(uri, variables)`:
    - checks the ID against `NOTE_ID_PATTERN` from `src/notes/ids.ts`
    - calls `getNote()`
    - returns `{ contents: [{ uri: "note://<id>", mimeType: "text/plain", text: note.text }] }`
    - throws `ResourceNotFoundError(uri, message)` with the contract's two messages
    - turns `NotesStorageError` into `ProtocolError(ProtocolErrorCode.InternalError, STORAGE_DOWN)`
  - `registerNoteResources(server)`:
    1. Calls `server.registerResource("note", new ResourceTemplate("note://{id}", { list: undefined }), { title, description, mimeType }, readNote)`.
    2. Then replaces `resources/list` with
       `server.server.setRequestHandler("resources/list", …)`. The handler checks the cursor
       against `NOTE_ID_PATTERN` (otherwise `ProtocolError(InvalidParams, …)`), calls
       `listNotes({ limit: 50, cursor })`, and returns the resources, plus `nextCursor` while more
       exist.

    Its comment says why: the built-in list can't page. It also says why the order matters: it
    must come after `registerResource`, which throws if a handler already exists.
- [X] T015 [US1] Call `registerNoteResources(server)` in `step-03-resources-and-prompts/src/server.ts`, after the four tools.
- [X] T016 [US1] Run `npm run typecheck` and `npm test` in `step-03-resources-and-prompts/`. `resources.test.ts` and every step 02 test pass.
- [X] T017 [US1] Local Inspector check (quickstart.md section 2), with `npm run dev`:
  - `tools/call create_note`
  - `resources/templates/list`
  - `resources/list`
  - `resources/read` of the new note
  - `resources/read` of `note://note_0000000000000000`, which must give the not-found message

  Save the outputs in the scratchpad for NOTES.md. Stop only the processes this task started.

**Checkpoint**: Notes are resources locally. US1's live part waits for the deploy (Phase 6) and
T032.

---

## Phase 4: User Story 2 - A manager runs the weekly summary (Priority: P2)

**Goal**: There is exactly one prompt, `summarize_notes`. It has an optional `tag` (a note kind,
in any letter case, with blank meaning all kinds), suggestions for the tag, and ready-made text
that names the 7-day window and says how to gather and summarize the notes.

**Independent Test**: The Inspector lists one prompt with one optional argument. Getting it with
no tag, and with `meeting`, returns the contract's text with real dates. `phone call` gives the tag
error.

### Tests for User Story 2 (write first; they must fail) ⚠️

- [X] T018 [P] [US2] Create `step-03-resources-and-prompts/test/prompt.test.ts` (FR-008 to FR-010, SC-003, SC-005):
  - **Fixed clock**: `buildSummaryPrompt({ now: new Date("2026-12-03T09:30:00.000Z") })` equals the
    contract's no-tag description and text exactly. That means "from 2026-11-26 09:30 to
    2026-12-03 09:30 UTC", the cut-off `2026-11-26T09:30:00.000Z`, and "on or after 2026-12-03".
    With `tag: "meeting"` it equals the meeting variant exactly.
  - **prompts/list**: exactly one prompt, `summarize_notes`, with the contract's title and
    description, and `arguments` of
    `[{ name: "tag", description: <contract text>, required: false }]`.
  - **prompts/get**:
    - `{}` and `{ tag: "" }` give the no-tag variant.
    - `{ tag: "meeting" }` and `{ tag: " Meeting " }` give the meeting variant.
    - In each case the dates in the text are within a minute of now, and 7 days apart.
  - **Bad tag**: `{ tag: "phone call" }` is rejected with `-32602`. The message starts with
    `Invalid arguments for prompt summarize_notes:` and contains the contract's tag message. T021
    pins the full text.
  - **Completion**: `client.complete(...)` for the argument `tag` gives:
    - `""`: all five kinds, in order
    - `"m"`: `["meeting"]`
    - `" E"`: `["email"]`
    - `"x"`: `[]`

    The server capabilities include `completions`.
  - **Legacy era**: `prompts/get` with `{ tag: "call" }` works for a 2025-era client.

### Implementation for User Story 2

- [X] T019 [US2] Create `step-03-resources-and-prompts/src/prompts/summarize-notes.ts`, per the contract and research R7 and R8:
  - `TAG_MESSAGE` and `TAG_DESCRIPTION`, word for word from the contract.
  - `TagSchema`:
    `z.string().trim().toLowerCase().refine((v) => v === "" || NOTE_KINDS.includes(v as NoteKind), { error: TAG_MESSAGE })`.
  - `completeTag(value)`: the `NOTE_KINDS` that start with the trimmed, lowercased value.
  - `buildSummaryPrompt({ now, tag })`, a pure function:
    - The window runs from `now − 7 days` to `now`.
    - `{START}` and `{END}` are each date's `toISOString().slice(0, 16).replace("T", " ")`.
    - `{START_ISO}` is `start.toISOString()`. `{TODAY}` is `end.toISOString().slice(0, 10)`.
    - It returns `{ description, messages: [{ role: "user", content: { type: "text", text } }] }`,
      with the contract's text for both variants.
  - `registerSummarizeNotes(server)`:
    - calls `server.registerPrompt("summarize_notes", { title, description, argsSchema: z.object({ tag: completable(TagSchema, completeTag).optional().describe(TAG_DESCRIPTION) }) }, ({ tag }) => buildSummaryPrompt({ now: new Date(), tag: tag || undefined }))`
    - has a comment saying why the prompt holds no note text (R8)
- [X] T020 [US2] Call `registerSummarizeNotes(server)` in `step-03-resources-and-prompts/src/server.ts`, after `registerNoteResources`.
- [X] T021 [US2] Run `npm run typecheck` and `npm test` in `step-03-resources-and-prompts/`.
  - Pin the exact SDK-wrapped tag error into `test/prompt.test.ts`.
  - Copy that exact text into the contract's prompts/get "Error" line in
    `specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md`.
  - Every test passes.
- [X] T022 [US2] Local Inspector check (quickstart.md section 2):
  - `prompts/list`
  - `prompts/get` with no tag
  - `prompts/get` with `tag=meeting`
  - `prompts/get` with `"tag=phone call"`, which must give the error

  Save the outputs in the scratchpad for NOTES.md.

**Checkpoint**: The prompt works locally. Its live run in Claude waits for T033.

---

## Phase 5: User Story 3 - Clients hear when the list of notes changes (Priority: P3)

**Goal**: After each successful save or delete, the tools publish `resources_list_changed`
through `handler.notify.resourcesChanged()`. Listening streams on the same handler receive
`notifications/resources/list_changed`. It is best effort, and it never fails a tool.

**Independent Test**: With a listening stream open locally, a save and then a delete each produce
a notification within 2 s. A failed call produces none. The two curl commands show the same
thing.

### Tests for User Story 3 (write first; they must fail) ⚠️

- [X] T023 [P] [US3] Create `step-03-resources-and-prompts/test/notifications.test.ts` (FR-007, SC-004, research R12):
  - **Acknowledgement**: in the modern era, `client.listen({ resourcesListChanged: true })` gives
    `honoredFilter` `{ resourcesListChanged: true }`. Asking for all three list types still gives
    only `{ resourcesListChanged: true }`.
  - **Changes**: with `setNotificationHandler("notifications/resources/list_changed", …)`
    registered, a `create_note` from a second client produces a notification within 2 s. A
    `delete_note` of that note produces a second one.
  - **No change**: a failed `create_note` (empty text) and a `delete_note` of an unknown ID produce
    no notification within 500 ms.
  - **After close**: once the subscription is closed, `create_note` still succeeds.
  - **Fallback**: if the in-process listen stream doesn't stream under the Vitest plugin, read the
    listen response body from `exports.default.fetch` instead, and parse its `data:` frames. Record
    which way was used.

### Implementation for User Story 3

- [X] T024 [P] [US3] Create `step-03-resources-and-prompts/src/events.ts`:
  - `export interface NotesEvents { notesChanged(): void }`.
  - `announce(events)` calls `notesChanged()` inside `try`/`catch`. A failure logs one short line,
    with no request data, and is never rethrown.
  - A comment says the event is a hint for listeners on the same handler only (R1).
- [X] T025 [US3] Wire the events through the server and tools:
  - `step-03-resources-and-prompts/src/server.ts`: `createServer(events: NotesEvents)` passes
    `events` to `registerCreateNote` and `registerDeleteNote`.
  - `src/tools/create-note.ts`: call `announce(events)` after `saveNote` succeeds.
  - `src/tools/delete-note.ts`: call `announce(events)` only when a note was deleted.
  - No result or message changes (FR-001).
- [X] T026 [US3] In `step-03-resources-and-prompts/src/index.ts`, write `const handler = createMcpHandler(() => createServer({ notesChanged: () => handler.notify.resourcesChanged() }));`.
  - Keep the existing comments on why there is one handler and a server per request.
  - Add a why-comment: the closure runs at request time, holds no request data, and reaches only
    this handler's listeners.
- [X] T027 [US3] Run `npm run typecheck` and `npm test` in `step-03-resources-and-prompts/`. Every test passes, step 02's included.
- [X] T028 [US3] The curl demo (README prompt 3; quickstart.md section 3), against `npm run dev`:
  1. Start terminal A's listen command in the background, writing to a scratchpad file.
  2. Run terminal B's `create_note`, then a `delete_note` of the new note.
  3. Confirm that A's output has the acknowledgement and two `notifications/resources/list_changed`
     frames, each with `subscriptionId` `listen-1`.

  If a header or field had to change, fix `specs/step-03-resources-and-prompts/quickstart.md`.
  Keep the exact working commands and the trimmed output for NOTES.md. Stop only the processes
  this task started.

**Checkpoint**: All three primitives work locally, and the notification is shown two ways.

---

## Phase 6: Deploy (Shared, Once)

**Purpose**: One deploy, after the learner's yes, then live proof through the Inspector and a demo
data set.

- [X] T029 Deploy (FR-015):
  - Announce it and wait for the learner's yes.
  - Run `npm run deploy` in `step-03-resources-and-prompts/`.
  - Record the version ID and the URL `https://learn-mcp-step-03.yaseen-fde.workers.dev/mcp`.
  - Put the URL on line 1 of `step-03-resources-and-prompts/NOTES.md`.
- [X] T030 Live Inspector checks (FR-012, SC-007; US4's Inspector proof):
  - Against the live step 03 `/mcp`: `tools/list` (the four tools), `resources/templates/list`,
    `resources/list`, `resources/read`, `prompts/list`, and `prompts/get` with and without
    `tag=meeting`.
  - Against the live step 01 and step 02 URLs: `tools/list` still answers.
  - Record the results in `step-03-resources-and-prompts/NOTES.md`.
- [X] T031 Seed the live demo set with `tools/call create_note` through the Inspector:
  - Karachi Foods, call: "Called Ali, wants a price list on Friday", with a follow-up date
  - Karachi Foods, meeting
  - Lahore Traders, meeting
  - Islamabad Mart, email

  Record their IDs in the scratchpad. They stay live, so graders find notes to attach.

---

## Phase 7: Live checks in the clients

**Purpose**: The README's Testing targets, in story order. Keep
`npx wrangler tail learn-mcp-step-03 --format json` running as proof of each call. Crop private
details from every screenshot.

- [X] T032 [US1] claude.ai: attach a note (FR-011, SC-002). Use Playwright, after the learner signs in:
  - **Setup**:
    - In Settings, then Connectors, turn step 02's connector **off**, because the tool names are
      the same.
    - Add "Stockroom step 03" with the live URL, and turn it on in a new chat.
    - Connector toggles persist across chats, so note what was on.
  - **Attach**:
    - Open the composer's "+" menu and look for this connector's notes.
    - Attach `Karachi Foods (call, …)` and ask "What did Ali ask for?". The answer must come from
      the attached text.
    - The tail must show `resources/list` and `resources/read`.
  - **If Claude shows no resources**: record that, with the date and what the menu shows, and go
    to T036 and T037.
  - **Evidence**: save `step-03-resources-and-prompts/claude.png`, showing the attached note.
- [X] T033 [US2] claude.ai: run the prompt (FR-011, SC-003), in the same setup:
  - Find `summarize_notes` in the "+" menu, or by typing `/`.
  - Run it with no tag, then with the tag `meeting`.
  - The tail must show `prompts/get`, then `tools/call` with `mcp-name` `list_notes`.
  - The summary covers the T031 notes. With the tag, it covers only the two meetings.
  - Add the prompt run to the evidence:
    - `claude.png`, if one cropped picture can show both the attached note and the prompt run
    - otherwise a second file, `claude-prompt.png`

  If Claude shows no prompts, record it and go to T036 and T037. Afterwards, put the connector
  toggles back as T032 found them.
- [X] T034 [US1] Claude Desktop, by the learner (FR-011). (Partly checked by Claude on 2026-12-03 at the learner's request: the menus match claude.ai; the attach and the prompt run were not finished, because the app went blank on a slow connection.) In a new chat, they open the "+" menu, try one attach and one `summarize_notes` run, and say what Desktop showed. Record it in `step-03-resources-and-prompts/NOTES.md`, or write "not checked" if the learner skips it.
- [X] T035 [US4] ChatGPT (FR-012). Use Playwright, after the learner signs in:
  - **Setup**: in Plugins, choose **Add**, then **Add custom MCP server**. Use "Stockroom step
    03", the live URL and **No authentication**. Tick "I understand and want to continue", then
    **Create as a plugin**, then **Connect**.
  - **Look**: in a new chat, pick the plugin with **@**. Check the "+" and "@" menus for notes to
    attach or a prompt to run.
  - **Tools**: ask "What notes do I have for Karachi Foods?". The tail must show the
    `openai-mcp` client calling `list_notes`.
  - **Evidence**:
    - Save `step-03-resources-and-prompts/chatgpt.png`.
    - Record in `NOTES.md` what ChatGPT shows for resources and prompts, with the date.
- [X] T036 [US4] Inspector fallback screenshots, needed if any client showed neither resources nor prompts:
  1. Run `npx -y @modelcontextprotocol/inspector@2.17.0`, and connect with Streamable HTTP to the
     live `/mcp`.
  2. In **Resources**, list the notes and read the Karachi Foods call note. Save
     `step-03-resources-and-prompts/inspector-resources.png`.
  3. In **Prompts**, get `summarize_notes` with `tag=meeting`. Save
     `step-03-resources-and-prompts/inspector-prompt.png`.

  Stop only the Inspector process this task started.
- [X] T037 [US4] If no Claude client showed resources or prompts, apply the spec's fallback assumption (skipped on 2026-12-03: claude.ai showed both):
  - In `specs/step-03-resources-and-prompts/spec.md`, change FR-011 and the "Done when" to accept
    the Inspector proof, with the reason and the date.
  - Say the same in `step-03-resources-and-prompts/NOTES.md`.
  - Skip this task if Claude showed both.

**Checkpoint**: The live evidence is in, for every client the README names.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: The README's written answers, the secret check, a clean run, NOTES.md and the
end-of-step review.

- [X] T038 [P] Answer README prompt 3's explanation in `step-03-resources-and-prompts/NOTES.md` (FR-013):
  - **Why the notification reaches only clients with an open `subscriptions/listen` stream on the
    same handler**: the in-memory bus lives in one handler, in one isolate. Agents doesn't expose a
    shared `bus`. 2025-era clients can't listen at all.
  - **Why that is fine for this step**: it is a hint, and lists are always read fresh. Durable
    Objects (step 11) and events (step 15) come later.
  - **The demo**: the two curl commands, with the real output from T028.
- [X] T039 [P] Answer README prompt 4 in `step-03-resources-and-prompts/NOTES.md` (FR-013):
  - why MCP prompts are rarely used today
  - how a skill served over MCP (step 10) differs: who picks it, when it loads, and why it works
    better across clients

  Read `step-10-skills-over-mcp/README.md` and the MCP prompts page first, cite them, and quote
  nothing the sources don't say.
- [X] T040 Answer README prompt 5 in `step-03-resources-and-prompts/NOTES.md` (FR-013). For each feature, say whether it is a tool, a resource or a prompt, and why:
  - each of the four tools
  - the `note://` resource and its template
  - `summarize_notes`
  - the list-changed notification

  Suggest anything that should move, for example:
  - `get_note`, which overlaps the resource, but the model needs a tool
  - an account-level resource for "attach an account's notes"
  - `resource_link` blocks in the prompt
- [X] T041 Answer README prompt 6 in `step-03-resources-and-prompts/NOTES.md` (FR-013): how to attach a note and run the prompt in claude.ai, Claude Desktop and ChatGPT, and how to check with the MCP Inspector. Use what T032 to T036 actually showed.
- [X] T042 Secret and scope check in `step-03-resources-and-prompts/` (FR-016, SC-008, gates G1 and G3):
  - `git status` shows no `.dev.vars`, `.wrangler/` or `node_modules/`.
  - A search for tokens, keys and account IDs finds nothing. The KV namespace id is allowed: it is
    an identifier.
  - Only `.dev.vars.example` holds config.
  - No bootcamp-owned file has changed, including `step-03-resources-and-prompts/README.md`.
- [X] T043 Run the quickstart.md flow from a clean `npm ci` in `step-03-resources-and-prompts/` (typecheck, tests, then dev with the Inspector). Fix any drift between `specs/step-03-resources-and-prompts/quickstart.md` and the code.
- [X] T044 Finish `step-03-resources-and-prompts/NOTES.md` (FR-017):
  - the URL on the first line
  - "Done when", answered yes or no with evidence
  - the run, test and deploy commands, including the namespace command
  - the test counts and files
  - the local and live Inspector results
  - the client results, with UTC times from the tail
  - the answers from T008 and T038 to T041
  - the screenshots, each with a one-line description
  - known limits:
    - no sign-in, so demo data only, and anyone with the URL can read and delete notes
    - notifications reach only the same instance
    - up to about 60 s for KV changes to spread
    - client support for resources and prompts varies
  - a Reflection section with the three prompts, left for the learner, as the last section
- [X] T045 End-of-step review of `step-03-resources-and-prompts/` (constitution V, `docs/panaversity-ai-method.md`):
  - Run the tests and the README's submission checklist.
  - Grade Correctness, Security, and Clarity out of 10, each with evidence. Improve toward 9.5 in
    at most 3 rounds. A failed test outweighs any grade.
  - Record the grades in NOTES.md.
  - Step 03 is not a milestone, so no second-AI review or defence video is needed.
- [X] T046 Hand-off to the learner (Claude never commits; on 2026-12-03 the learner asked Claude to run the sync, commit, tag and push: commit 522d650 and tag `step-03-done` are on origin). In `step-03-resources-and-prompts/`, the learner:
  - syncs the fork
  - reads the diff in GitHub Desktop. It also holds step 02's leftovers:
    `history/prompts/step-02-tool-design/027` and `028`,
    `history/prompts/general/029-hackathon-progress-status.general.prompt.md`, and the T047 mark in
    `specs/step-02-tool-design/tasks.md`
  - writes the reflection in `step-03-resources-and-prompts/NOTES.md`
  - commits, tags `step-03-done` and pushes origin
  - keeps the `learn-mcp-step-03` Worker and its namespace live until they are graded

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: In order. T002 needs T001's plan to have been shown. T006 needs T005's
  passing run, so the learner approves on a working copy.
- **Foundational (Phase 2)**: Needs Setup, and blocks every story. T011 comes after T010 fails.
- **US1 (Phase 3), US2 (Phase 4) and US3 (Phase 5)**: Each needs Foundational. Each one's code is
  independent of the others, but T015, T020 and T025 all edit `src/server.ts`, so they never run
  at the same time.
- **Deploy (Phase 6)**: Needs US1 to US3 (the one-deploy option), or only US1 (the MVP).
- **Live checks (Phase 7)**: Need T029 to T031. They run in story order: T032 before T033, then
  T034 to T037.
- **Polish (Phase 8)**: Needs Phase 7. T046 comes last.

### Within Each Story

- Tests come first, and they must fail: T010 before T011; T013 before T014; T018 before T019;
  T023 before T024 to T026.
- The order is: module, registration in `src/server.ts`, passing tests, local Inspector or curl.
  Then deploy and the live check.

### Parallel Opportunities

- Foundational: T009 and T010.
- After Foundational: the three test files (T013, T018 and T023) can be written together.
- Then the three new modules (T014, T019 and T024) can be written together, because they are
  separate files. Their `src/server.ts` edits are applied one at a time.
- Polish: T038 and T039.

---

## Parallel Example: after Foundational

```text
# Write the three failing test files together (different files):
Task: "Create step-03-resources-and-prompts/test/resources.test.ts"      (T013)
Task: "Create step-03-resources-and-prompts/test/prompt.test.ts"         (T018)
Task: "Create step-03-resources-and-prompts/test/notifications.test.ts"  (T023)

# Then the three modules together:
Task: "Create step-03-resources-and-prompts/src/resources/note-resources.ts"  (T014)
Task: "Create step-03-resources-and-prompts/src/prompts/summarize-notes.ts"   (T019)
Task: "Create step-03-resources-and-prompts/src/events.ts"                    (T024)

# Then, one at a time: T015, T020, T025 and T026 (src/server.ts, src/tools/*, src/index.ts)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): note resources, tests, the local Inspector.
3. Deploy (T029 to T031), then T032 (attach in Claude).
4. **Stop and validate**: a note can be attached from the live URL. The learner reads the diff and
   commits.

### Incremental Delivery

1. US1: notes as resources (the MVP).
2. US2: the `summarize_notes` prompt.
3. US3: list-changed notifications, with the curl demo.
4. US4: ChatGPT and the Inspector fallback.
5. Polish: the written answers, NOTES.md and the review. Then the learner tags `step-03-done`.

### One-Deploy Option (recommended)

Each deploy needs the learner's approval. Finish US1 to US3 locally first (T013 to T028), then
deploy once (T029). The live checks then run in story order (T032 to T037).

---

## Notes

- [P] tasks touch different files and depend on no unfinished task.
- [USn] labels trace each task to its story in spec.md.
- Stop after each logical group, so the learner can read the diff and commit in GitHub Desktop
  (Claude never commits).
- Learner-only:
  - the namespace approval in T006
  - the deploy approval in T029
  - the sign-ins in T032, T033 and T035
  - the Claude Desktop check in T034
  - the reflection in T044
  - all of T046
- Never:
  - edit `step-03-resources-and-prompts/README.md`
  - keep notes or request data in module scope (the notifier closure holds none)
  - deploy with step 02's KV id
  - commit `.dev.vars`
