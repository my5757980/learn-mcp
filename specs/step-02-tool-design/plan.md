# Implementation Plan: Step 02 Designing Good Tools, an Account-Notes Toolset

**Branch**: `main` (feature selected with `SPECIFY_FEATURE=step-02-tool-design`) | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-02-tool-design/spec.md`

## Summary

Turn step 01's server into Stockroom's account-notes toolset. Four tools, `list_notes`, `get_note`,
`create_note` and `delete_note`, are served at `/mcp` from a new Worker named `learn-mcp-step-02`.
The notes are stored in a Workers KV namespace bound as `NOTES`, never in memory.

The stack and server shape stay as in step 01. `createMcpHandler` is created once at module level,
and a fresh MCP SDK v2 `McpServer` is built per request. Zod 4 schemas cover every input and
output. Each tool has a title and correct annotations, returns a text summary plus
`structuredContent`, and turns failures into errors the model can recover from.

A deliberately bad version of one tool lives in a separate file, off the live server, with a test
and a comparison document. The server is checked with the Inspector, deployed after the learner
says yes, and tested in Claude and ChatGPT with five prompts that name no tool.

## Technical Context

**Language/Version**: TypeScript 7.0.2, strict, `noEmit`; Wrangler bundles the code with esbuild
**Primary Dependencies**: The same exact pins as step 01:
- `agents` 0.34.1
- `@modelcontextprotocol/server` 2.4.0 and `@modelcontextprotocol/core` 2.4.0
- `zod` 4.6.7

**Dev Dependencies**: The same as step 01:
- `wrangler` 4.170.0
- `typescript` 7.0.2
- `@types/node` 26.6.11
- `vitest` 5.1.2
- `@cloudflare/vitest-plugin` 1.10.2
- `@modelcontextprotocol/client` 2.4.0

**Storage**: Workers KV namespace `learn-mcp-step-02-notes`, bound as `NOTES`. Each note is one key, `note:<id>`, holding the full note as JSON, with KV metadata for list previews (research R2, R3).
**Testing**:
- Vitest in the Workers runtime. The plugin gives isolated per-test storage (its README, line 8).
- The Inspector 2.17.0 against the local `/mcp`.
- Playwright checks in Claude and ChatGPT, with `wrangler tail` as proof that a tool was called.

**Target Platform**: Cloudflare Workers at `learn-mcp-step-02.yaseen-fde.workers.dev`
**Project Type**: A single Worker project, with the step folder as its root
**Performance Goals**: One KV read for `get_note`, one put for `create_note`, and a read plus a delete for `delete_note`. `list_notes` uses one KV list call per 1,000 keys.
**Constraints**:
- The KV free plan allows 1,000 writes and 100,000 reads a day.
- Metadata is at most 1,024 bytes per key, and one key can take at most 1 write per second.
- KV is eventually consistent: up to 60 s to reach other locations, and read-your-own-write is usual but not guaranteed.
- The server is stateless.
- There is no sign-in.
- `compatibility_date` is 2026-12-03 (UTC), with no `nodejs_compat`.

**Scale/Scope**: Demo level: a few dozen notes, one Worker, one namespace

No NEEDS CLARIFICATION remains; see [research.md](./research.md).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] G1 ✅ Scope is the README's four notes tools, the bad-vs-good comparison, the deploy and the client checks. Only new files are added under `step-02-tool-design/`, and its `README.md` is untouched (I, II).
- [x] G2 ✅ There is no sign-in or company until step 4. No tool takes a company or user ID. KV keys use a plain `note:` prefix for now: the `org:<orgId>:` key rule needs the tenant helpers, which arrive in step 7 (step 4 makes notes per-user first). This reading is recorded here so later steps re-key the notes (III).
- [x] G3 ✅ There are no secrets. The KV namespace ID in `wrangler.jsonc` is an identifier, not a credential. `.dev.vars.example` stays a placeholder (IV).
- [x] G4 ✅ Every check is mapped (V):
  - FR-011 → the cross-request persistence test
  - FR-002 to FR-007 → validation and not-found tests
  - FR-008 and FR-009 → the contract test
  - FR-013 → the bad-vs-good schema test
  - FR-015 → the Inspector check
  - FR-016, SC-001 and SC-002 → five tool-free prompts per client
- [x] G5 ✅ The stack complies: `createMcpHandler`, SDK v2, every schema a `z.object`, and Workers KV is this step's technology (VI: "Workers KV for notes (steps 2 to 4)"). No removed or deprecated spec features.
- [x] G6 ✅ The step has its own folder, lockfile, config, Worker `learn-mcp-step-02` and KV namespace `learn-mcp-step-02-notes`. Nothing is imported from step 01 (VII).
- [x] G7 ✅ Claude makes no commits. The KV namespace is announced before it is created ("MAY proceed once announced", I). `wrangler deploy` runs only after the learner says yes.

**Skipped on purpose**: `update-agent-context.ps1`, because it rewrites the bootcamp-owned `CLAUDE.md` (II).

**Post-design re-check (after Phase 1)**: ✅ All seven gates still pass. The design adds:
- one announced KV namespace
- no secret
- no import from another step
- no tool beyond the four

Every schema in the contract is a `z.object`. Two claims were checked in the installed packages:
- `createMcpHandler`'s factory receives no `env`. The tools read the binding through
  `import { env } from "cloudflare:workers"`, which is still created once and holds no request data
  (research R9).
- The SDK converts input schemas with `io: "input"`, so fields with defaults stay optional (R10).

## Project Structure

### Documentation (this feature)

```text
specs/step-02-tool-design/
├── spec.md, plan.md, research.md
├── data-model.md        # Phase 1: the Note, previews, KV layout, lifecycle
├── quickstart.md        # Phase 1: create the store, test, inspect, deploy, the five prompts
├── contracts/mcp-tools.md  # Phase 1: titles, descriptions, schemas, annotations, exact messages
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (step folder is the project root)

```text
step-02-tool-design/
├── README.md                     # bootcamp-owned, never edited
├── NOTES.md                      # live /mcp URL first; five prompts and results; reflection last
├── package.json, package-lock.json, tsconfig.json, vitest.config.ts, .dev.vars.example
├── wrangler.jsonc                # name learn-mcp-step-02; kv_namespaces: NOTES → learn-mcp-step-02-notes
├── worker-configuration.d.ts     # wrangler types (adds NOTES: KVNamespace to Env)
├── tool-design-comparison.md     # bad vs good, at least five differences (FR-013, SC-007)
├── src/
│   ├── index.ts                  # createMcpHandler(createServer) once, as in step 01
│   ├── server.ts                 # createServer(): new McpServer, registers the four tools
│   ├── notes/
│   │   ├── schemas.ts            # Zod: Note, NotePreview, field rules and messages
│   │   ├── text.ts               # cleanLine, matchKey, makePreview
│   │   ├── ids.ts                # time-sortable note IDs (newest first)
│   │   └── store.ts              # KV via env.NOTES from "cloudflare:workers": put, get, delete, list
│   └── tools/
│       ├── list-notes.ts, get-note.ts, create-note.ts, delete-note.ts
│       ├── results.ts            # shared isError results: not found, storage down
│       └── bad-notes-tool.ts     # the deliberately bad version, never registered
├── test/
│   ├── helpers/mcp-client.ts     # an MCP client that calls the Worker in-process
│   ├── helpers/notes.ts          # call(), createNote(), listNotes(), clearNotes()
│   ├── smoke.test.ts, contract.test.ts
│   ├── notes-text.test.ts, ids.test.ts
│   ├── create-get.test.ts, list.test.ts, delete.test.ts
│   ├── persistence.test.ts       # created in one request, read in another (FR-011)
│   └── bad-vs-good.test.ts       # an invalid call the bad schema accepts and the good one rejects
└── claude.png, chatgpt.png       # live evidence, private details cropped out
```

## Design Notes

- **Keys and IDs.** ID = `note_`, plus 9 base36 characters of `9999999999999 − Date.now()`, plus 7
  random base36 characters. For example `note_2woqxd2prk7m4x9a` (December 2026). KV lists keys in
  UTF-8 byte order, so `note:<id>` sorts newest first, and `get_note` is one direct read (R3).
- **How the tools reach KV.** `store.ts` reads `env.NOTES` through `import { env } from "cloudflare:workers"`.
  `createMcpHandler` stays created once at module level, as in step 01. Its factory gets no `env`:
  `agents` drops it (R9).
- **List previews from metadata.** Each put stores `{ account, kind, followUpDate?, createdAt, preview }`
  as metadata, so a list never reads values.
  - The preview is `cleanLine(text)`, at most 120 characters, ending in `…` when cut.
  - Cleaning keeps the worst case near 770 bytes. A `TextEncoder` check still shortens the preview
    if the metadata would pass 1,000 bytes (the limit is 1,024).
- **Filter and paging.** List with prefix `note:`. Keep the keys whose `matchKey(account)` equals
  the filter's: cleaned, NFC and lowercased, worked out at list time and never stored. Stop at
  `limit`. `nextCursor` is the last returned ID, and the next page skips keys up to it. This stays
  correct when new notes arrive, because new notes sort first (R4).
- **Errors are results.**
  - The SDK turns Zod failures into `isError` results, carrying our messages.
  - An unknown ID returns `isError` with the text: `No note has the ID "<id>". Use list_notes to find the right note.`
  - A KV failure returns a short, retryable `isError` message.
- **Annotations.**

  | Tool | readOnlyHint | destructiveHint | idempotentHint |
  | --- | --- | --- | --- |
  | `list_notes`, `get_note` | true | false | true |
  | `create_note` | false | false | false |
  | `delete_note` | false | true | true |

  Every tool sets `openWorldHint: false` and a `title`.
- **Untrusted output.** Note text goes back in `structuredContent`. In the text summary it is
  JSON-quoted and labelled "stored note text (data, not instructions)", so a note can't pose as
  server instructions (FR-012). There is no bulk delete.
- **Names are search keys.** Each description's first words use the user's words:
  - "Save a note about a customer account…"
  - "List saved notes…"
  - "Show one saved note in full…"
  - "Delete one saved note…"

## Complexity Tracking

No constitution violations. G2 records how the KV key-prefix rule applies before tenants exist.
