# Implementation Plan: Step 03 Resources and Prompts, Notes to Attach and a Ready-Made Summary

**Branch**: `main` (feature selected with `SPECIFY_FEATURE=step-03-resources-and-prompts`) | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-03-resources-and-prompts/spec.md`

## Summary

Copy step 02's notes server into a new Worker, `learn-mcp-step-03`, with its own KV namespace.
Keep its four tools exactly as they are, and add the other two MCP primitives.

**Resources**:
- Every note is a read-only resource at `note://<id>`, under the template `note://{id}`.
- The resource list is paged at 50, newest first. Each entry is titled with the account, the kind
  and the date.
- Reading a note returns its text as plain text.

**One prompt**: `summarize_notes`.
- Its optional `tag` is a note kind, and the server suggests the kinds as the user types.
- It returns one text message that tells the model how to gather the last 7 days' notes with
  `list_notes`, `get_note` and `note://` resources, and how to summarize them.
- It holds no note text, so note text can never pose as the user's words.

**Notifications**: after each successful save or delete, the tools call
`handler.notify.resourcesChanged()`. The SDK delivers `notifications/resources/list_changed` to
`subscriptions/listen` streams on the same handler. It is a best-effort hint, because the bus is
in-memory per Worker isolate (research R1).

The server declares only what it delivers: list changes for resources, and none for tools or
prompts.

**Evidence**: tests in the Workers runtime, Inspector checks, two curl commands that show the
notification, a deploy after the learner says yes, and live checks in claude.ai and ChatGPT. Where
a client shows neither resources nor prompts, the Inspector is the fallback.

## Technical Context

**Language/Version**: TypeScript 7.0.2, strict, `noEmit`; Wrangler bundles the code with esbuild
**Primary Dependencies**: The same exact pins as step 02:
- `agents` 0.34.1, whose `createMcpHandler` exposes `notify`
- `@modelcontextprotocol/server` 2.4.0 (`McpServer`, `ResourceTemplate`, `completable`,
  `ResourceNotFoundError`, `ProtocolError`) and `@modelcontextprotocol/core` 2.4.0
- `zod` 4.6.7

**Dev Dependencies**: The same as step 02:
- `wrangler` 4.170.0
- `typescript` 7.0.2
- `@types/node` 26.6.11
- `vitest` 5.1.2
- `@cloudflare/vitest-plugin` 1.10.2
- `@modelcontextprotocol/client` 2.4.0, which has `listen()`, `listResources`, `readResource`,
  `getPrompt` and `complete`

**Storage**: Workers KV namespace `learn-mcp-step-03-notes`, bound as `NOTES`. The key layout and metadata are unchanged from step 02 (data-model.md). Nothing new is stored.
**Testing**:
- Vitest in the Workers runtime: resources, the prompt (including a fixed-clock unit test),
  notifications through `client.listen()`, capabilities, and step 02's tool tests unchanged.
- Inspector 2.17.0, its CLI locally and live, and its UI for fallback screenshots.
- Playwright in claude.ai and ChatGPT.
- `wrangler tail` as proof of what each client called.

**Target Platform**: Cloudflare Workers at `learn-mcp-step-03.yaseen-fde.workers.dev`
**Project Type**: A single Worker project, with the step folder as its root
**Performance Goals**:
- `resources/list`: one KV list call per 1,000 keys, reading metadata only.
- `resources/read`: one KV get.
- `prompts/get`: no storage call at all.
- A notification arrives within 2 s locally (SC-004).

**Constraints**:
- The server is stateless: no data is kept in memory between requests.
- The notification bus is in-memory per handler, and Agents doesn't expose `bus` (R1).
- KV is eventually consistent, taking up to 60 s.
- Results keep the 2026-07-28 cache defaults, `ttlMs: 0` and `private` (R6).
- `compatibility_date` is the UTC day of the copy, with no `nodejs_compat`.
- There is no sign-in until step 4.

**Scale/Scope**: Demo level: tens of notes, one Worker, one namespace, one prompt, one resource template

No NEEDS CLARIFICATION remains; see [research.md](./research.md).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] G1 ✅ Scope is the README's build (notes as resources, one prompt with a tag, list-changed notifications, the NOTES.md explanations, a deploy and the client checks). Only new files are added under `step-03-resources-and-prompts/` and `specs/step-03-resources-and-prompts/`. The step's `README.md` is untouched (I, II).
- [x] G2 ✅ There is no sign-in or company until step 4. No tool, resource or prompt takes a company or user ID. Keys keep step 02's plain `note:` prefix, with the same reading as step 02's G2: the `org:<orgId>:` prefix arrives with the tenant helpers (III).
- [x] G3 ✅ There are no secrets. The KV namespace id is an identifier. `.dev.vars.example` stays a placeholder (IV).
- [x] G4 ✅ Every check is mapped (V):
  - FR-002 to FR-006, and SC-001 → `resources.test.ts`
  - FR-008 to FR-010, and SC-003 (fixed clock) → `prompt.test.ts`
  - FR-007 and SC-004 → `notifications.test.ts`, plus the curl demo
  - FR-001 and SC-006 → step 02's tests, unchanged
  - capabilities → `contract.test.ts`
  - FR-011 and FR-012 → the claude.ai, Claude Desktop (learner) and ChatGPT checks, plus the Inspector, locally and live
  - SC-005 → the error tests
  - SC-007 → the step 01 and step 02 URLs checked after the deploy
- [x] G5 ✅ The stack complies:
  - `createMcpHandler` from `agents/mcp/server`, created once
  - SDK v2 (`registerResource`, `registerPrompt`, `completable`)
  - Zod 4: the prompt's `argsSchema` is a `z.object`
  - The 2026-07-28 spec: `subscriptions/listen`, `-32602` for not found, cache fields
  - Nothing removed or deprecated: no sessions, no `initialize` in the modern path, no Sampling, no Logging
- [x] G6 ✅ The step has its own folder, lockfile, config, Worker `learn-mcp-step-03` and KV namespace `learn-mcp-step-03-notes`. Nothing is imported from step 02 (VII).
- [x] G7 ✅ Claude makes no commits. The learner approves creating the KV namespace (an account change) and the deploy, at the time.

**Skipped on purpose**: `update-agent-context.ps1`, because it rewrites the bootcamp-owned `CLAUDE.md` (II).

**Post-design re-check (after Phase 1)**: ✅ All seven gates still pass. The design adds:
- one KV namespace, with approval
- no secret
- no import from another step
- no new tool
- no stored data

Four claims were checked in the installed packages, not assumed:
- `notify` exists on the Agents handler (R1).
- `McpServer`'s list handler drops `nextCursor`, so it is replaced (R5).
- A resource miss is `-32602` with `data.uri` (R4).
- The listen router honors only declared capabilities (R3).

## Project Structure

### Documentation (this feature)

```text
specs/step-03-resources-and-prompts/
├── spec.md, plan.md, research.md
├── data-model.md                    # Phase 1: Note (unchanged), note resource, page, prompt, change event
├── quickstart.md                    # Phase 1: set up, Inspector, curl demo, deploy, client checks
├── contracts/mcp-resources-and-prompts.md   # Phase 1: exact shapes, texts and error messages
├── checklists/requirements.md
└── tasks.md                         # /sp.tasks
```

### Source Code (step folder is the project root)

```text
step-03-resources-and-prompts/
├── README.md                         # bootcamp-owned, never edited
├── NOTES.md                          # live /mcp URL first; the README explanations; results; reflection last
├── package.json, package-lock.json, tsconfig.json, vitest.config.ts, .dev.vars.example
├── wrangler.jsonc                    # name learn-mcp-step-03; NOTES → learn-mcp-step-03-notes
├── worker-configuration.d.ts         # wrangler types
├── src/
│   ├── index.ts                      # handler once; createServer({ notesChanged: () => handler.notify.resourcesChanged() })
│   ├── server.ts                     # createServer(events): capabilities, the four tools, note resources, the prompt
│   ├── events.ts                     # NotesEvents type; announce() runs notesChanged and never throws
│   ├── notes/                        # unchanged: schemas.ts, text.ts, ids.ts, store.ts
│   ├── tools/                        # unchanged, except create-note.ts and delete-note.ts take events
│   ├── resources/
│   │   └── note-resources.ts         # template + readNote, the paged resources/list handler, toNoteResource
│   └── prompts/
│       └── summarize-notes.ts        # tag schema, completion, buildSummaryPrompt (pure), registration
├── test/
│   ├── helpers/mcp-client.ts         # client "step-03-tests" (modern or legacy era)
│   ├── helpers/notes.ts              # step 02 helpers, plus seedNotes() through the store
│   ├── smoke, contract, notes-text, ids, create-get, list, delete, persistence .test.ts   # step 02, unchanged apart from names
│   ├── resources.test.ts             # 0/1/25/60 notes, paging, read, Urdu and emoji, templates, errors
│   ├── prompt.test.ts                # list, get (no tag, meeting, " Meeting ", ""), bad tag, completion, fixed clock
│   └── notifications.test.ts         # listen ack (honored subset), create → event, delete → event, failed call → none
├── claude.png, chatgpt.png           # live evidence, private details cropped out
└── inspector-resources.png, inspector-prompt.png   # only if a client shows neither (fallback)
```

**Not copied from step 02**: `bad-notes-tool.ts`, `bad-vs-good.test.ts`, `tool-design-comparison.md`, `NOTES.md` and its PNGs (R13).

## Design Notes

- **Wiring the notifier.**

  ```ts
  const handler = createMcpHandler(() =>
    createServer({ notesChanged: () => handler.notify.resourcesChanged() }),
  );
  ```

  - The closure runs at request time, after `handler` exists. It holds no request data.
  - `announce(events)` wraps the call in `try`/`catch`. A failed publish is logged and never fails
    the tool.
  - `create_note` announces after the KV `put`.
  - `delete_note` announces only when a note was removed.

- **Capabilities.** The server is built with
  `new McpServer(info, { capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: true } } })`.
  `completable` adds `completions` itself.

- **Resources.**
  - The template is registered with `list: undefined`. Then `resources/list` is replaced with a
    paged handler (R5), registered after `registerResource`, because the order is enforced.
  - Each entry is built from KV metadata only: `toNoteResource(preview)` gives
    `{ uri, name, title, description, mimeType }`.
  - `readNote(uri, { id })`:
    - checks the pattern `^note_[0-9a-z]{16}$`
    - calls `getNote(id)`
    - returns `{ contents: [{ uri: "note://<id>", mimeType: "text/plain", text }] }`
    - throws `ResourceNotFoundError` with the contract's messages (bad ID, or not found)
    - turns `NotesStorageError` into `ProtocolError(InternalError)`
  - Addresses the template can't match get the SDK's `Resource not found: <uri>` (R4).

- **Prompt.**
  - `TagSchema` is `z.string().trim().toLowerCase().refine(v => v === "" || isNoteKind(v), { error: TAG_MESSAGE })`.
    It is wrapped as `completable(TagSchema, completeTag).optional().describe(TAG_DESCRIPTION)`.
  - The callback runs `buildSummaryPrompt({ now: new Date(), tag: tag || undefined })`. This pure
    function returns the contract's description and text. The window is
    `[now − 7 days, now]`, formatted in UTC.
  - The fixed-clock test calls it directly.

- **Untrusted data.**
  - Resource content is the note text alone, as plain text, as the README says.
  - Titles and descriptions carry the account and preview that step 02 already cleaned to single
    lines.
  - The prompt holds no note data, and tells the model that note text is data, never instructions.
  - Nothing in step 03 lets a note or resource trigger a write. The prompt says it is a read-only
    task.

- **The curl demo.** The two commands in quickstart.md (the listen stream, then a save) are run
  against `npm run dev` during implementation. Their exact working form and output go into
  NOTES.md (README prompt 3).

- **Client checks.**
  - Turn off step 02's connector while testing step 03, because the tool names are the same.
  - Record what claude.ai, Claude Desktop and ChatGPT show, with dates (R10).
  - If a client shows neither resources nor prompts, the Inspector UI screenshots are the evidence
    the README allows.

## Spec amendments from planning

- **FR-006 and SC-005**: our "list again" message can cover only addresses that match
  `note://{id}`. Other addresses (`note://`, `note://a/b`, another scheme) get the SDK's standard
  not-found error (-32602), which still names the address (R4). The spec is updated to match.
- **Assumptions (client support)**: the docs were checked on 2026-12-03, and none of them states
  resource or prompt support for any client (R10). The live checks decide, as the spec already
  says.

## Complexity Tracking

No constitution violations.

The one non-default SDK use is the replaced `resources/list` handler. It goes through the public
`Server.setRequestHandler` API. Its reason (the built-in list can't page) and its ordering guard
are commented in the code and recorded in R5.
