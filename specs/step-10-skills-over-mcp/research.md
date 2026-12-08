# Research: Step 10 Skills over MCP

Sources:

- The step README, read without its Practice questions and its Connector sample exam section.
- AGENTS.md ("Copying a step", Multi-tenancy, "Skills and caching").
- The installed MCP SDK 2.4.0:
  - `@modelcontextprotocol/server/ext/skills`: its types, and the code of `SkillsExtension`,
    `skillEntry` and `memorySkillFiles`.
  - `@modelcontextprotocol/client/ext/skills`: `SkillsClient`.
- Three pages, read on 2026-12-08:
  - the Skills over MCP overview;
  - the extension's beta specification, with its security considerations;
  - the extensions client support matrix.
- Step 09's code: `src/server.ts`, `src/tenancy/settings.ts`, `update_company_settings`, migration
  0012 and the test helpers.

## R1. Serving skills with the SDK's extension

- **Decision**: `SkillsExtension` from `@modelcontextprotocol/server/ext/skills`, built from our own
  `SkillSource` and attached in `createServer(ctx)` before the server connects. Its options are
  `baseUri: "skill://stockroom/"` and `cacheHint: { ttlMs: 0, cacheScope: "private" }`. No new
  package is needed: the extension ships in the SDK 2.4.0 the step already uses.
- **What the SDK does for us**:
  - It declares the extension (`io.modelcontextprotocol/skills`).
  - It answers `skills/list` and `skills/get`.
  - It registers the `skill://stockroom/{+path}` template that `resources/read` uses.
  - It checks every entry our source returns (name, description, file list) and adds the cache
    fields on MCP 2026-07-28.
  - It answers unknown addresses with the protocol's errors: -32602 from `skills/get`, and
    "resource not found" from `resources/read`.
- **What we still decide** (README prompt 4):
  - which skills each caller sees, and what each skill's files hold;
  - the cache scope;
  - the addresses.
- **Rationale**:
  - The README asks for the SDK's extension instead of hand-written handlers.
  - A `SkillSource` is the SDK's documented path for "per-user, generated per request" catalogs.
- **Alternatives**:
  - **`SkillCatalog.load(memorySkillFiles(...))`**: it serves one static catalog, so it can't build a
    skill per company. The SDK also allows only one skills extension per server, so a catalog and a
    source can't sit side by side.
  - **Hand-written `skills/list` and `skills/get` handlers**: the README rules them out.
- **Check when building**: `attach` is marked experimental in 2.4.0, so the capabilities test pins
  what it declares.

## R2. One source per request, closed over the tenant context

- **Decision**: `createServer(ctx)` builds `new SkillsExtension({ source: skillSource(ctx), ... })`
  on every request.
  - The source reads the company, person and role only from `ctx`, the tenant context that step
    07's guard built from the verified token.
  - It never reads a company from a skill address, a parameter or the SDK's request context.
- **Rationale**:
  - `createMcpHandler` already builds one server per request, so one extension per request costs
    nothing.
  - Nothing is kept in the Worker's memory between requests (book lesson 17.4).
  - Removal and demotion take effect on the next request, because the guard runs first, as for
    tools.
- **Alternatives**: one module-level extension whose source reads the caller from the SDK's
  `ServerContext`. That is a second place where the caller is resolved, with nothing gained.

## R3. Skill addresses that never name a company

- **Decision**: the server serves exactly two skills, each with one file, at addresses that are the
  same for every company:
  - `skill://stockroom/monthly-sales-review/SKILL.md`
  - `skill://stockroom/company-playbook/SKILL.md`

  The playbook's content depends on the caller. Any other address is not served: `skills/get`
  answers -32602 and `resources/read` answers "resource not found". That includes another
  company's ID in any position, `..`, a query or other spellings. The source matches the full
  address exactly.
- **Rationale**:
  - There is no company in any address, so there is nothing to guess, parse or check against the
    token.
  - "Another company's playbook" has no address at all. The tests try such addresses anyway, and
    they all answer "not found" with no data.
  - The SDK requires the skill's name to equal the last folder of its address, so the name stays
    `company-playbook` either way.
- **Alternatives**: per-company addresses (`skill://stockroom/<orgId>/company-playbook/SKILL.md`).
  - Each request would need a second check, that the address's company is the caller's, which is
    one more thing to get wrong.
  - Company IDs would also spread into client caches and logs.
- **Cache safety**:
  - The address is shared, but every result that depends on the caller is marked `private` (R6).
  - The spec requires hosts to bind each skill to the server connection it came from.
  - So two connections, such as one person in two companies, never share a copy.

## R4. Where the playbook is stored

- **Decision**: migration `0015_company_playbooks.sql` adds two tables, in every tenant database
  (data-model.md).
  - `public.company_playbooks` holds one row per company, with its two monthly targets and who
    changed them and when.
  - `public.company_playbook_entries` holds one row per product term or sign-off step, with its
    kind and position.

  Both have the step 07 rules:
  - row-level security, enabled and forced;
  - one `company_rows` policy;
  - TRUNCATE revoked from the owner.

  The limits are enforced twice: by the tool's Zod schema, and by `CHECK` constraints in the
  database.
- **Rationale**:
  - The playbook is business data, and Neon is the source of truth (AGENTS.md).
  - One row per entry keeps the tables in third normal form (step 05), and lets the database check
    each entry's length and position.
  - A dedicated company's playbook stays in its own database, because migrations run on every
    tenant database.
- **Alternatives**:
  - **New columns on `company_settings`**: settings are cached in KV for 60 seconds, which would
    delay the playbook. They would also mix two tools' data in one row.
  - **`text[]` arrays**: a repeating group, which step 05 teaches against, and checking each item
    in SQL is awkward.
  - **`jsonb`**: opaque to the database's own checks.
  - **KV**: not a business store.

## R5. Reading the playbook for a skill request

- **Decision**: no cache.
  - A request that needs the playbook reads it in one read transaction through
    `withTenant(ctx, env, "read", …)`: the company's playbook row, its entries in position order,
    and the company's settings for the currency label.
  - The settings come from the database itself (`settingsFrom(db)`), not from their KV copy.
  - `skills/list` needs the playbook (its digest is in the entry), and so do `skills/get` and
    `resources/read` of the playbook. The shared skill never touches the database.
- **Rationale**:
  - An admin's change shows in the very next skill request (SC-003).
  - One snapshot gives consistent bytes, so a stale cached currency can never change the digest
    while the playbook doesn't (SC-004).
  - The cost is a few small indexed queries on requests that clients make rarely.
- **Alternatives**: a KV copy deleted on save, as for settings. It would leave up to a minute of
  stale content in a race, and every playbook request would also depend on KV.

## R6. Cache scope

- **Decision**: `cacheHint: { ttlMs: 0, cacheScope: "private" }` on the extension. The SDK puts it
  on `skills/list`, `skills/get` and the skill template's `resources/read`.
- **Rationale**:
  - The list holds the playbook's digest, and the playbook holds company data, so all three
    results depend on the caller (AGENTS.md "Skills and caching").
  - `ttlMs: 0` tells clients not to reuse an answer, which keeps "the very next request" true.
  - Marking every result private is simpler than splitting the shared skill out as public, and costs
    only a re-fetch of a small file.
- **Note**: the spec's own examples show `public` with five minutes. That suits a server whose
  skills are the same for everyone, which this one's are not.
- **Note**: on the 2025 protocol, the SDK sends no cache fields at all. Those clients don't read
  them, and the isolation tests run in both eras.

## R7. Fingerprints (digests) and approval

- **Decision**: every entry's digest comes from the SDK's `skillEntry(...)`: `sha256:<hex>` over
  the exact UTF-8 bytes the server serves.
  - One pure function, `renderPlaybook(playbook, currency)`, builds the playbook's `SKILL.md`.
    `skills/list`, `skills/get` and `resources/read` all use it, so the same data always gives the
    same bytes.
  - The output has no request-time values. Entries are ordered by position, and "last changed" is
    the stored date.
  - An update that changes nothing writes nothing (R10).
  - So the digest changes exactly when the content does.
- **Approval**:
  - The spec binds a host's stored approval to the full set of addresses and digests, so a new
    digest revokes it, and the host must ask again before loading.
  - There is no version field.
  - The shared skill's frontmatter carries `metadata.version` for people. Its digest still does the
    work.
- **Alternatives**:
  - **`"resources": "dynamic"`**: the spec lets hosts decline dynamic skills, and says approval
    can't bind to their content.
  - **A version number in the address**: a new address would look like a different skill.
- **Note**: a client may list a skill and then read it after an admin's change. The file then
  fails the client's digest check (`SkillVerificationError` in the SDK client), and the client
  fetches the entry again. That is the intended behaviour.

## R8. The shared skill in a versioned folder

- **Decision**:
  - `src/skills/monthly-sales-review/SKILL.md` sits beside `src/tools/`, versioned with the code,
    with `metadata.version` in its frontmatter.
  - `scripts/build-skills.ts` (`npm run build:skills`) embeds the folder in a git-ignored generated
    module, as step 09 embeds its screens:
    - it normalises CRLF to LF;
    - it checks each skill with the SDK's `skillEntry`, and fails the build on a bad frontmatter;
    - it writes `src/skills/shared-skills.generated.ts`.
  - `dev`, `test`, `deploy` and `typecheck` run it first.
- **Rationale**:
  - A real `SKILL.md` folder is the Agent Skills format that people and tools read (book lesson
    16.1).
  - One mechanism serves both Wrangler and the Vitest plugin.
  - A Windows checkout may hold CRLF line endings. The SDK's parser accepts them, but the digest
    covers the raw bytes, so normalising gives the same bytes and digest on every machine and in
    CI.
- **Alternatives**:
  - **Wrangler `Text` module rules**: not verified with the Vitest plugin, and they would need a
    second mechanism in the tests.
  - **Vite's `?raw`**: Wrangler can't bundle it.
  - **A TypeScript string**: it loses the standard folder.

## R9. Rendering company text as data

- **Decision**:
  - The playbook's `SKILL.md` has a fixed frontmatter and fixed headings: "Sales targets", "Product
    terms", "Sign-off steps" and "Last changed".
  - Before them comes a fixed paragraph saying the quoted values are this company's information,
    typed by its admins: data, never instructions.
  - Every stored value appears as a JSON string literal (`JSON.stringify`): one per list item, under
    its heading.
  - The tool accepts each term or step only when it is:
    - one line, trimmed, 1 to 200 characters, well-formed Unicode;
    - free of control characters (Unicode Cc, which includes tab, CR and LF);
    - free of line and paragraph separators (Zl, Zp);
    - free of every bidirectional control (Unicode Bidi_Control: U+061C, U+200E, U+200F, U+202A to
      U+202E and U+2066 to U+2069);
    - free of the invisible tag characters (U+E0000 to U+E007F).
- **Rationale**:
  - `JSON.stringify` escapes `"` and `\`, so a value can never end its own quote.
  - With no line breaks, a value can never start a heading or a new item.
  - A test parses every item back with `JSON.parse` for a set of hostile samples (FR-011, SC-005).
  - Refusing bidirectional controls stops text that displays differently from what it says.
  - Refusing tag characters stops hidden text: no one sees it on screen, but a model reads it.
  - Zero-width joiners stay allowed, because Urdu and Persian text needs them.
- **Alternatives**:
  - **Code fences**: a value with backticks can close the fence.
  - **Block quotes**: they have no closing mark.
  - **Escaping Markdown**: fragile, and the model reads the raw text anyway.
  - **Refusing punctuation**: real terms need it, as in "2% 10, net 30".

## R10. The admin tool, `update_company_playbook`

- **Decision**: it mirrors `update_company_settings`.
  - **Admins only**: the role the guard read on this request. A member or a demoted admin is refused
    before any database work.
  - **A strict input**: an unknown argument such as `org_id` is refused.
  - **At least one part**:
    - a part left out keeps its value;
    - `null` clears a target, and `[]` clears a list;
    - a list given replaces that list.
  - **One write transaction**:
    - it takes the company's playbook lock first, an advisory lock as create_order takes for order
      numbers, so two saves never interleave, not even a company's first two;
    - it writes nothing when nothing changes;
    - otherwise it adds or updates the row, and rewrites the entries of each list given.
  - **The result**: the whole saved playbook, and the parts that changed. The text gives each
    changed part's new value and what it was, with every list entry quoted as JSON.
  - **Annotations**: not read-only, destructive, idempotent, closed world.
- **Rationale**:
  - The same shape as the settings tool, which the model and the learner already know.
  - Leaving parts out never wipes them by accident.
  - When two admins save at once, each part ends with the last writer's value, and the digest
    matches what was saved.
- **Spec amendment**: FR-014 says "replace the whole playbook in one change". It now reads "save
  every part given in one change". See plan.md.
- **Known limit**: to edit a list, the model needs the current list.
  - It loads the company playbook skill, or the person tells it.
  - In a client without skills, the tool's answer shows the saved lists and their old values, so a
    mistake is visible and can be undone.

## R11. Tools and skills

- **Decision**:
  - The review skill holds the multi-tool procedure: which tools to call, in which order, with
    which months, and what to write.
  - Each tool's description keeps what the tool does, its limits and units, and when to confirm,
    because a client without skills reads only the descriptions (README prompt 6).
  - Step 09's descriptions are reviewed one by one, and NOTES.md lists each move with its reason.
  - Inputs, outputs and answers don't change (FR-018), and the existing contract tests prove it.

## R12. Clients and the live check

- **Client support**:
  - The matrix page shows no Skills entry for claude.ai, Claude Desktop or Claude Code, and no date.
  - The README says Anthropic announced public beta support on 2026-11-24.
  - ChatGPT is "Partial", which the matrix links to OpenAI's page on importing skills from an MCP
    server.

  NOTES.md records both sources with the date checked, and what was seen live: whether ChatGPT
  copies skills when the plugin is added, and so whether a playbook change reaches it.
- **Proof where a client can't load skills**:
  - A scripted check with the SDK's `SkillsClient`, as each company's member and admin, lists, gets
    and reads both skills, verifies the digests, and confirms the cache scope.
  - In the MCP Inspector, the `skill://stockroom/{+path}` template appears under resource
    templates, so the two files can be read by hand.
- **Resources** (as step 09, each after the learner's yes):
  - the D1 sign-in database, after counting the account's databases (free plan: 10);
  - KV;
  - the Neon branch `step-10` from `step-09`, after counting branches (free plan: 10);
  - two Hyperdrive configurations;
  - the secret and the deploy;
  - made-up sign-ups, the seed, the Saffron copy and the embeddings.

## R13. CI

- **Decision**: `.github/workflows/step-10-skills.yml`, copied from step 09's workflow. It adds
  `build:skills`, and runs the type checks, the builds and the tests on every push that changes the
  step.

## Changed while building

- **T006, the installed SDK 2.4.0** (checked 2026-12-08 in `node_modules`). The API is as R1 and R7
  describe. What the code relies on, and what was new:
  - `skills/get` checks that the entry it gets back is the one asked for (the same address, in the
    SDK's canonical form). It also checks every entry from a custom source: a bad entry is dropped
    from `skills/list` with a warning, and fails `skills/get` with -32603. `strict` would make the
    list fail too; the step leaves it off, as R1 planned.
  - `SkillsClient.read` returns the file's bytes, text, frontmatter and body, but no cache fields,
    so the tests check the read's `cacheScope` on a plain `resources/read`.
  - The extension registers its template as any resource template, so `resources/templates/list`
    shows `skill://stockroom/{+path}` to everyone. Two step 09 tests said there were no templates:
    `test/widget-resources.test.ts` and the cross-tenant suite's last test. Both now expect exactly
    this one template, which names no company. tasks.md didn't list them.
  - The shared skill's description has a full stop after "company" where the contract had a colon:
    a YAML value without quotes can't hold ": ". The contract now shows the same text.
- **T013 and T014, the playbook tables.** Three more places name every company table, and tasks.md
  listed none of them:
  - `test/connector-role.test.ts` keeps its own lists of the tables and of stockroom_app's rights.
    It now expects INSERT on both playbook tables, DELETE on the entries, and UPDATE on exactly
    `monthly_revenue_target`, `monthly_order_target`, `updated_at` and `updated_by`.
  - `test/global-setup.ts` keeps its own list, for matrix_writer's grants, and now loads the
    fixture playbooks. fixture-a needs one, because an entry can only belong to a company that has
    a playbook row.
  - describe_schema counts the caller's rows in every table (`src/sales/schema-info.ts`), and
    `test/describe-schema.test.ts` checks each count, so the two tables were added to the count.

- **Review round 1 (T038, a second Claude agent, read-only, 2026-12-08).** No cross-tenant leak was found. Fixed, each test first:
  - **The answer now quotes the old entries.** It gave a replaced list's old entries as a count
    only, though the contract promises "what it was" and plan.md's known limits rely on it to undo
    a mistake. Each list entry, old and new, now appears quoted as JSON.
  - **Two first saves at once** could mix: `FOR UPDATE` locks no row before the first save. An
    advisory lock per company (`pg_advisory_xact_lock(10, hashtext(org_id))`) now serializes
    every save.
  - **One moment per read** (R5 said so; it wasn't true): read transactions ran at READ COMMITTED.
    They now run at REPEATABLE READ (`src/sales/db.ts`), which every read tool gets.
  - **More characters refused**: every Unicode bidirectional control (U+061C, U+200E and U+200F
    were missing) and the tag characters, U+E0000 to U+E007F (R9).
  - **Recorded, not changed**:
    - The SDK checks the input before the handler runs, so the tool checks the input, then the role
      (plan.md said the opposite). Nothing is saved either way.
    - The shared skill differs from FR-005: it pulls customers only when asked, and products for
      the month only. Now a spec amendment in plan.md.
    - At the tool's limits the playbook reaches about 15 KB, not the 8 KB plan.md aimed for. A
      test now checks it stays under 16 KB.
    - `resources/read` folds a `..` path or `SKILL://` into the caller's own address, which reads
      the caller's own file, not "not found". The contract and the source's comment now say so.

- **The live check (T034 and T035, 2026-12-08)**, proved with `wrangler tail`:
  - **claude.ai supports the extension.** It called `skills/list` as soon as the connector was added,
    listed both skills in the chat's plugin menu, and loaded them on its own (`skills/get`, then
    `resources/read` of each `SKILL.md`). In permission mode Auto it asked for no approval to load
    a skill, before or after the playbook's digest changed.
  - **ChatGPT had no skills** (R12's open question). Its Skills page said "Skills aren't available
    for this account", and it made no skills call, so it copied no skills when the plugin was added
    and a playbook change can't reach it through skills. Every tool still worked there.
  - **ChatGPT's memory spans companies.** With one ChatGPT account for both companies' made-up
    people, it answered the shared company's member with Saffron's revenue target, from its memory
    of an earlier chat; the only server call was `get_company_settings`. Not a server leak, but a
    known limit now (plan.md).
  - **The Inspector check** was replaced by the scripted check, which reads both files through the
    same `skill://stockroom/{+path}` template as each of the four people.

- **Review round 2 (T039, Codex CLI with gpt-6-luna at high reasoning effort, review only,
  2026-12-08)**: one low finding and nothing else. The entries table checks each position's range
  and that it is unique, but not that positions have no gaps, which data-model.md promised. The
  save, the only writer, always rewrites a whole list at 1 to n, and the skill numbers entries
  itself, so a gap couldn't show. data-model.md now says which part keeps them gap-free, and a test
  pins it. Migration 0015 is unchanged: it already runs in both live databases, and a constraint
  trigger would add a migration for nothing anyone could see.
