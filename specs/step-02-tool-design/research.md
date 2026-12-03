# Research: Step 02 Designing Good Tools

Sources were checked on 2026-12-03:
- Cloudflare KV docs (limits, list keys, write key-value pairs, how KV works)
- `wrangler kv namespace create --help` (Wrangler 4.170.0)
- `zod/v4/core/regexes.js` (Zod 4.6.7)
- the `@cloudflare/vitest-plugin` README
- the project constitution

## R1. Creating the namespace

- **Decision**: Run `npx wrangler kv namespace create learn-mcp-step-02-notes --binding NOTES --update-config`. It creates the namespace and writes the `kv_namespaces` binding into `wrangler.jsonc`. Then run `npm run typecheck`, so `wrangler types` adds `NOTES: KVNamespace` to `Env`.
- **Rationale**: The flags `--binding` and `--update-config` exist in 4.170.0, and this answers README prompt 3 ("the Wrangler command"). Constitution Principle I: creating a resource a step asks for "MAY proceed once announced".
- **Alternatives**: Copying the ID into the config by hand is more error-prone. Automatic provisioning at deploy is not a documented flag in this version.

## R2. KV limits that shape the design

- **Decision**: Design within these numbers, all from the official KV docs:
  - Free plan: 1,000 writes a day and 100,000 reads a day.
  - Size limits: keys up to 512 B, metadata up to 1,024 B (serialized JSON), values up to 25 MiB.
  - At most 1 write per second to the same key (more can return 429).
  - Each Worker invocation can make up to 1,000 operations.
  - A list call returns at most 1,000 keys (also the default).
- **Rationale**: Each note gets a unique key, so the per-key write limit never bites. Previews live in metadata, so a list costs no reads.
- **Alternatives**: Reading every value when listing would be up to 20 reads per page; metadata is cheaper.

## R3. Keys and IDs, newest first

- **Decision**: Key = `note:<id>`. ID = `note_` + base36(9999999999999 − ms), padded to 9 characters + 7 random base36 characters.
- **Rationale**: "Keys are always returned in lexicographically sorted order according to their UTF-8 bytes". With lowercase base36 at a fixed width, an inverted time sorts newest first. Reading by ID is one `get`, and the random suffix stops two notes in the same millisecond from colliding: 7 base36 characters give about 78 billion combinations (4 would give 1.7 million, which a 1,000-ID test could collide on).
- **Alternatives**:
  - `crypto.randomUUID()` has no order.
  - A second time index key means two writes, which aren't atomic in KV.

## R4. Account filter and paging

- **Decision**: `list({ prefix: "note:", cursor })` in a loop. Keep the keys whose metadata `account`, turned into a match key (cleaned, NFC, lowercased), equals the filter's match key. The match key is worked out at list time, not stored, to keep metadata small. Stop at `limit` (1 to 50, default 20). `nextCursor` is the last returned note ID, and the next page skips keys up to and including it.
- **Rationale**: KV `list` has no start-after option. Skipping past the last ID stays correct when new notes arrive, because they sort first. An empty `keys` array can still come with `list_complete: false`, so the loop follows KV's cursor until the list is complete.
- **Alternatives**: Account-prefixed keys would make the global newest-first order impossible without a second index.

## R5. Consistency

- **Decision**: Accept it, and document it. Tests never depend on cross-location timing.
  - Changes are "usually immediately visible" where they were made, "not guaranteed".
  - Changes take up to 60 s or more elsewhere.
  - Negative lookups are cached too.
- **Rationale**: The README says this is fine for notes. SC-003 allows one minute live.

## R6. Validation rules (Zod 4.6.7)

- **Decision**: Use these rules:
  - `followUpDate`: `z.iso.date()`. Its regex (`regexes.js:73`) checks real calendar dates, including leap years, so it rejects 2026-02-30 and accepts 2028-02-29.
  - `kind`: `z.enum([...]).default("other")`, with a custom message listing the allowed values.
  - `account` and `text`: min, max and a not-only-spaces refine, as in step 01's `greet`.
  - `id`: `/^note_[0-9a-z]{16}$/`, with a message saying to use `list_notes`.
  - `limit`: `int().min(1).max(50).default(20)`.
- **Rationale**: One schema gives the type, the runtime check and the JSON Schema. Defaults keep `required` to account and text only. The contract test checks this.

## R7. Test storage

- **Decision**: Empty the test KV store before each test that counts notes (`clearNotes()` in `beforeEach`, through `env` from `cloudflare:workers`). The persistence test creates and reads a note within one test, through two separate client connections.
- **Rationale**: The plugin's README says it "implements isolated per-test storage", but plugin 1.10.2 has no such setting, and the first test run showed notes from earlier tests in the same file. Clearing first makes every count exact. The two requests in the persistence test are handled by two fresh `McpServer` instances, so the note can only survive between them through KV, which proves FR-011.

## R9. How the tools reach the KV binding

- **Decision**: `store.ts` uses `import { env } from "cloudflare:workers"` and reads `env.NOTES`. `src/index.ts` keeps step 01's `createMcpHandler(createServer)`, created once at module level.
- **Rationale**: Checked in the installed packages:
  - The SDK's factory type is `McpServerFactory = (ctx: McpRequestContext) => McpServer | ...`, and `McpRequestContext` carries `era` and the auth information, not `env`.
  - `agents`' stateless handler drops `env`: `const callable = (request, _env, ctx) => serve(request, void 0, ctx);` (`handler-stateless-B5hU3dxK.js:350`).
  - `worker-configuration.d.ts` declares `export const env: Cloudflare.Env` for `cloudflare:workers`, and step 01's tests already import `exports` from that module, so it works under the Vitest plugin too.

  Bindings are configuration, not request data, so this keeps the no-memory rule.
- **Alternatives**: Creating the handler inside `fetch` to close over `env` would rebuild it on every request and break the constitution's "created once at module level" (VI).

## R10. How Zod schemas become JSON Schema

- **Decision**: Use `.default()` for `kind` and `limit`, and rely on them staying optional for the model.
- **Rationale**: The SDK converts with `z.toJSONSchema(schema, { target: ..., io: 'input' })`. In input mode a field with a default is not required, so `required` is `["account", "text"]` for `create_note` and empty for `list_notes`. The contract test asserts both.
- **Alternatives**: `.optional()` plus a fallback in the handler works too, but the default would then be hidden from the model.

## R8. Risks

- **Decision**: Use demo data only, and state it in NOTES.md.
- **Rationale**: Anyone with the URL can create or delete notes, or use up the 1,000 writes a day. Sign-in arrives in step 4, so demo data keeps the risk harmless. The destructive annotation lets clients confirm deletes, and a server-side confirmation step comes in step 16.
