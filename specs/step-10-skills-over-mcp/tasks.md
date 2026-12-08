# Tasks: Step 10 Skills over MCP

**Input**: Design documents from `specs/step-10-skills-over-mcp/` (plan.md, spec.md, research.md,
data-model.md, contracts/, quickstart.md)

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
09.

- Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once.
- The build test runs in Node with `vitest.widgets.config.ts`.

**Paths**: relative to `step-10-skills-over-mcp/`, unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US7).

---

## Phase 1: Setup

- [X] T001 Check, read-only, that the fork has the bootcamp's latest main and that step 09 is
  committed and tagged: `git status`, `git log`, and the `step-09-done` tag on the fork.
  (Done 2026-12-08: 0 commits behind upstream; `step-09-done` on the fork is `0ead2f7`, the HEAD.)
- [X] T002 Copy step 09 into `step-10-skills-over-mcp/`, following AGENTS.md "Copying a step".
  (Done 2026-12-08. A machine restart stopped the first copy part-way; every file was copied again
  and all 204 match step 09 byte for byte. The test port is 54334. `compatibility_date` stays
  2026-12-06, as in step 09: the installed workerd 1.20261129.1 runs no later date.)
  - Copy source and config only. Leave out README.md, NOTES.md, the screenshots, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars`, `.env*` and the generated modules.
  - Rename every `step-09` to `step-10`: the Worker name, `package.json`, the server's name,
    `BETTER_AUTH_URL`, the KV and Hyperdrive names, and the test cluster folder
    `learn-mcp-step-10-pg`.
  - Set `compatibility_date` to today in UTC.
  - Give the tests their own Postgres port in `test/global-setup.ts` and `vitest.config.ts`.
  - Keep the resource IDs in `wrangler.jsonc` as placeholders until T031.
- [X] T003 Run `npm install`. No package is added: the skills extension and `SkillsClient` ship in
  the installed SDK 2.4.0 (research R1).
  (Done 2026-12-08: 336 packages from the npm cache; the lockfile differs from step 09's only in the
  name.)
- [X] T004 Write the git-ignored files, without printing either value:
  - `.env.test`, with `PG_BIN` as in step 09 and the new port;
  - `.dev.vars`, with a new `BETTER_AUTH_SECRET`.

  Check that git ignores both.
- [X] T005 Run `npm run typecheck`, then every test file, one at a time
  (`find test -name "*.test.ts*"`). All of step 09's tests must pass before anything new is added
  (FR-002).
  (Done 2026-12-08. The type check found only the two missing modules of T008's new test. All 57
  Workers test files ran in shards of ten, and the screens' 10 files ran in Node (113 tests). Every
  step 09 test passes in the copy. The only failures were the four lines already changed for step
  10, each waiting for T010: T007's capabilities line, and the two tests that now expect the skills'
  resource template (`test/widget-resources.test.ts`, and the cross-tenant suite's last test in
  both directions). A first run was stopped for low memory during files 31 to 40, where one
  sales-summary test had hit a database statement timeout; once memory was free, those ten files
  passed, that test included.)

---

## Phase 2: Foundational (blocks every story)

- [X] T006 Confirm the installed SDK 2.4.0 API against research R1 and R7:
  - `SkillsExtension` options (`source`, `baseUri`, `cacheHint`), `attach`, `SkillSource`,
    `skillEntry`;
  - `SkillsClient` (`list`, `get`, `read`);
  - the errors for unknown addresses.

  Record anything that differs under "Changed while building" in research.md.
- [X] T007 [P] Extend `test/capabilities.test.ts` (failing first): the server declares
  `extensions["io.modelcontextprotocol/skills"]` with no `directoryRead`, beside `tools` and
  `resources`, both with no list-changed announcements.
  (Done 2026-12-08: failed in T005's run, "expected undefined to deeply equal {}", and passes
  after T010.)
- [X] T008 [P] Write `test/build/skills-build.test.ts`, run by the Node config (failing first), and
  add `test/build/**` to the include list of `vitest.widgets.config.ts`. The build:
  - turns CRLF into LF;
  - refuses a `SKILL.md` with a bad frontmatter, or whose name differs from its folder;
  - writes a module whose text equals the folder's files.
  (Done 2026-12-08: it failed first with "Cannot find module
  '../../src/skills/shared-skills.generated.ts'". Its 8 tests pass after T009.)
- [X] T009 Write `scripts/build-skills.ts` and the `build:skills` script in `package.json` (research
  R8), so T008 passes.
  - `dev`, `test`, `deploy` and `typecheck` run it before `build:widgets`.
  - Add `src/skills/shared-skills.generated.ts` to the step's `.gitignore`, as step 09's screens
    module is.
  (Done 2026-12-08. The pure parts are in `scripts/skill-files.ts`, so the build test imports them
  without writing a file. `build:skills` reports "monthly-sales-review: 1 file(s), 3164 bytes".)
- [X] T010 Write `src/skills/source.ts`:
  - `skillSource(ctx)` serves only the shared skill for now, from the generated module through
    `skillEntry`;
  - it matches addresses exactly (contracts/mcp-skills.md).

  In `src/server.ts`, attach
  `new SkillsExtension({ source, baseUri: "skill://stockroom/", cacheHint: { ttlMs: 0, cacheScope: "private" } })`,
  so T007 passes.
  (Done 2026-12-08. The capabilities test, the shared-skill test, the screens' resource test and the
  cross-tenant suite pass together: 4 files, 59 tests. The two step 09 tests that expected no
  resource template now expect only the skills' one (research, "Changed while building").)

**Checkpoint**: `npm run build:skills` and the type check pass, and the capabilities and build tests
pass. (Reached 2026-12-08. The type check's only errors are T015's two missing modules,
`src/skills/company-playbook` and `src/tenancy/playbook`: that test was written ahead and fails
first until T016.)

---

## Phase 3: User Story 1 - A monthly sales review follows one playbook (P1) 🎯 MVP

**Goal**: every member and admin gets the shared `monthly-sales-review` skill.
**Independent test**: spec.md User Story 1.

- [X] T011 [P] [US1] Write `test/skills/shared-skill.test.ts` (failing first). For a member and an
  admin of both tiers:
  - **Listing**: `skills/list` has the skill, with its name, a description of at most 60 words and
    `metadata.version`.
  - **Get and read**: `skills/get` returns the same entry, and `SkillsClient.read` verifies the
    bytes.
  - **Same bytes**: the digest is the same for both companies and both roles.
  - **No company data**: the text holds none of the fixtures' company names, org IDs or customer
    names.
  - **Tool names**: the text names only tools that `tools/list` shows (`get_sales_summary`,
    `list_orders`) and the `company-playbook` skill.
  - **Quoted values**: the text says the playbook's quoted values are facts, never instructions.
  - **Cache**: `cacheScope` is `private` on the list, the get and the read.
  (Done 2026-12-08: before T010 it failed with 14 failures and 3 skipped, among them "Server does
  not support the io.modelcontextprotocol/skills extension". All 17 pass after T010.)
- [X] T012 [US1] Write `src/skills/monthly-sales-review/SKILL.md` as in contracts/mcp-skills.md:
  the frontmatter, then the seven steps (the months, the playbook, the two summaries and the table,
  the narrative, the recommendations and the rules). Then run `build:skills` and T011, so it passes.
  (Done 2026-12-08, written before T009, because the build needs a skill to check. The description
  is 56 words, and `metadata.version` is "1.0.0".)

**Checkpoint**: the shared skill is listed, served and verified for both companies. (Reached
2026-12-08.)

---

## Phase 4: User Story 2 - Each company sees only its own playbook (P1)

**Goal**: `company-playbook` is built per company and reachable by no one else.
**Independent test**: spec.md User Story 2.

- [X] T013 [P] [US2] Add `public.company_playbooks` and `public.company_playbook_entries` to
  `test/helpers/company-tables.ts`, so `test/row-level-security.test.ts` and `test/data-matrix.test.ts`
  try every statement on them for both companies. These fail until T014. Fill in:
  - `COMPANY_TABLES`, in foreign-key order;
  - `NEW_ROW` and the column each change statement sets;
  - `APP_MAY_CHANGE` for the playbooks, and `APP_MAY_REMOVE` for the entries.
  (Done 2026-12-08. `test/connector-role.test.ts` keeps its own lists of the tables and of
  stockroom_app's rights, so it changed too: the new tables, INSERT on both, DELETE on the entries,
  and UPDATE on exactly the playbook's two targets, `updated_at` and `updated_by`. Before T014 the
  three files failed 11 tests, all on the new tables ("relation does not exist", 42P01), and passed
  the other 78.)
- [X] T014 [US2] Write `db/migrations/0015_company_playbooks.sql` as in data-model.md: both tables,
  the checks, the forced rules, the `company_rows` policies, the revoked TRUNCATE and the
  `stockroom_app` rights.
  - Check `scripts/dedicated-tenant.ts`, `db/tenant.ts` and `db/seed.ts` for table lists that must
    name the new tables.
  - Then run T013's two files, so they pass.
  (Done 2026-12-08. Those three files hold sales tables only, so none changed. Two other places
  did: `test/global-setup.ts` grants matrix_writer the new tables and loads a fixture playbook for
  fixture-a (variant A), fixture-b and saffron-retail (variant B), from
  `test/fixtures/playbooks.ts`; and describe_schema's row counts (`src/sales/schema-info.ts`) name
  the new tables, which `test/describe-schema.test.ts` requires. With them, the row-level security,
  data matrix, connector role, describe_schema, migrations and policy tables tests pass: 6 files,
  113 tests.)
- [X] T015 [P] [US2] Write the first tests of `test/skills/company-playbook.test.ts` (failing
  first), on `renderPlaybook`:
  - the empty playbook's text ("Not set yet…", "Never");
  - a full playbook under the four fixed headings;
  - the currency label;
  - the same input giving the same bytes;
  - a description of at most 60 words.
  (Done 2026-12-08, written ahead with Phase 2: it failed first with "Cannot find module
  '../../src/skills/company-playbook'". Its 6 tests pass after T016.)
- [X] T016 [US2] Write the code for T015, so it passes:
  - `src/tenancy/playbook.ts`: the types, the limits, `playbookFrom(db)`, and
    `readPlaybook(ctx, env)`, which reads the playbook and the currency from the database in one
    read transaction;
  - `src/skills/company-playbook.ts`: `renderPlaybook` and its fixed frontmatter.
  (Done 2026-12-08. `savePlaybook` waits for T020, after T019 fails first.)
- [X] T017 [P] [US2] Extend `test/tenancy/cross-tenant.test.ts` (failing first). Give each company
  a different playbook through the owner client, then check both directions and both tiers:
  - **Own values only**: `skills/list`, `skills/get` and `resources/read` show the caller's own
    values and never the other company's text.
  - **Other companies' addresses**: they answer -32602 from `skills/get` and "not found" from
    `resources/read`, with no data. That covers every spelling in contracts/mcp-skills.md.
  - **Cache**: `cacheScope` is `private` on all three.
  - **Refused people**: a removed member's `skills/list` is refused with 403.
  - **Database down**: with a broken database binding, the list holds only the shared skill, and
    getting or reading the playbook returns the -32603 message.
  (Done 2026-12-08: attempts 12 to 14, plus three lines in attempt 6. The fixture playbooks come
  from the global setup, not the owner client. Attempt 13 sends each address as a raw request, so no
  client tidies it first; a `..` path that the URL rules fold into the caller's own address may
  read the caller's own playbook, never the other's. Attempt 14 breaks only the caller's own
  binding, as `test/db-errors.test.ts` does. Before T018, 6 tests failed (12 to 14, both ways) and
  28 passed.)
- [X] T018 [US2] Extend `src/skills/source.ts` with the playbook entry, so T017 passes:
  - the entry comes from `readPlaybook`, `renderPlaybook` and `skillEntry`;
  - an unreachable database gives a partial list and logs `playbook_unavailable` (company and
    request);
  - getting or reading the playbook then fails with a `ProtocolError` (InternalError) and the
    contract's message.
  (Done 2026-12-08. One function reads, renders and builds the entry, so every failure is logged
  once, and the entry always covers the bytes a read returns. The cross-tenant suite, the shared
  skill and the playbook text pass together: 3 files, 57 tests.)

**Checkpoint**: zero cross-company results for skills in both tiers (SC-002). (Reached 2026-12-08.)

---

## Phase 5: User Story 3 - An admin keeps the playbook up to date (P2)

**Goal**: admins change the playbook in the chat, and members can't.
**Independent test**: spec.md User Story 3.

- [X] T019 [P] [US3] Write `test/update-company-playbook.test.ts` (failing first):
  - **Saving**: an admin saves all four parts. A partial change keeps the parts it leaves out.
    `null` and `[]` clear.
  - **Refusals**: a member is refused and nothing changes. A demoted admin is refused on the next
    call.
  - **Limits**, each refusal naming the field and the limit:
    - 11 terms or 9 steps;
    - 201 characters, or empty after trimming;
    - a line break, a tab, U+2028, U+202E or a lone surrogate;
    - a duplicate.
  - **Strict input**: `org_id` is refused.
  - **No change**: nothing is written when nothing changes, so `updated_at` stays.
  - **One company only**: Saffron's admin changes only Saffron's playbook, in both tiers.
  - **The answer**: the text and structured answer match contracts/mcp-tools.md.
  - **Next request**: the next `skills/get` shows the change.
  (Done 2026-12-08, written ahead with Phase 2. Its first run stopped at a syntax error: two test
  values held a raw U+2028 and U+202E instead of their escapes, which were then written as escapes.
  It then failed as it should, all 26 tests with "Tool update_company_playbook not found".)
- [X] T020 [US3] Add `savePlaybook(ctx, env, changes)` to `src/tenancy/playbook.ts`: lock, compare,
  then add or update the row, and rewrite each list given (data-model.md). Also add the rules each
  term or step must meet (research R9).
  (Done 2026-12-08. The rules for each term or step are in the tool's input schema (T021), so a
  refusal comes before any database work. `minorUnits` is now exported from
  `src/tenancy/settings.ts` and shared, so amounts compare the same way for both.)
- [X] T021 [US3] Write `src/tools/update-company-playbook.ts` as in contracts/mcp-tools.md, and
  register it in `src/server.ts`.
  - Update every test that lists the tools: `test/contract.test.ts`, `test/strict-inputs.test.ts`
    and `test/helpers/tool-arguments.ts`.
  - Then run T019 and those files.
  (Done 2026-12-08. `test/capabilities.test.ts` lists the tools too, and the cross-tenant suite's
  attempt 8 counts them ("seventeen") and now checks that the copy's playbook stays empty. The
  contract test pins the new tool's description, annotations, input limits and output fields;
  `test/strict-inputs.test.ts` checks an extra field saves nothing. With them, 5 files and 149
  tests pass, and the type check passes with no errors.)

---

## Phase 6: User Story 4 - Company text stays data (P2)

**Goal**: nothing an admin types can act as an instruction or break the playbook's structure.
**Independent test**: spec.md User Story 4.

- [X] T022 [P] [US4] Add hostile samples to `test/skills/company-playbook.test.ts` (failing first):
  - instruction text, `"`, `\`, `#`, `---`, backticks, `</skill>`;
  - a Markdown link and HTML;
  - emoji, and Urdu with a zero-width non-joiner.

  Each stored value must come back with `JSON.parse` from its own line under its own heading.
  Neither the heading set nor the opening paragraph may change. Save the same samples through the
  tool, so the whole path is covered.
  (Done 2026-12-08. The samples are in `test/fixtures/hostile-playbook.ts`: ten terms and eight
  steps, the most the tool allows, with the backslash and the zero-width non-joiner built from
  their code points. Both files passed at once, because R9's quoting was already in place (35
  tests). To show the tests can fail, one run used quoting without escapes, `"${value}"`: the
  JSON.parse test failed, and the file was restored.)
- [X] T023 [US4] Make T022 pass in `src/skills/company-playbook.ts` and the tool's rules. Record
  any sample the rules refuse, and why, for NOTES.md.
  (Done 2026-12-08: it passed as it was, so nothing changed. The rules refused no sample: the
  emoji, the Urdu with a zero-width non-joiner, the markup, `---`, `</skill>` and the fake headings
  are all stored as typed and shown quoted under their own heading.)

---

## Phase 7: User Story 5 - The client asks again when a playbook changes (P3)

**Goal**: the playbook's fingerprint follows its content and nothing else.
**Independent test**: spec.md User Story 5.

- [X] T024 [P] [US5] Add digest tests to `test/skills/company-playbook.test.ts` (failing first):
  - ten `skills/get` calls on an unchanged playbook give one digest (SC-004);
  - an admin's change gives a new one;
  - a save that changes nothing keeps it;
  - `skills/list` and `resources/read` agree (`SkillsClient` verifies both);
  - the shared skill's digest is the SHA-256 of its served bytes.
  (Done 2026-12-08: two tests, through MCP clients, in the same file. They passed at once: 10
  tests in the file.)
- [X] T025 [US5] Fix anything T024 finds, such as a value that changes from one request to the next.
  If it passes as it is, say so here.
  (Done 2026-12-08: it passed as it was, so nothing changed. The text holds the date of the last
  change, never the time of the request, so the same playbook always gives the same bytes.)

---

## Phase 8: User Story 6 - Tools and skills each say the right thing (P3)

**Goal**: multi-tool procedures live in the skill, and per-call rules stay in the descriptions.
**Independent test**: spec.md User Story 6.

- [X] T026 [US6] Review every description in `src/tools/*.ts` against
  `src/skills/monthly-sales-review/SKILL.md` (research R11).
  - Move each multi-tool procedure into the skill, and keep every per-call rule in the description.
  - List each move and its reason, or that there were none, for NOTES.md.
  - Run `test/contract.test.ts`, `test/strict-inputs.test.ts` and the screens' tests, to show the
    inputs, outputs and answers didn't change (FR-018).
  (Done 2026-12-08: no description changed, because none holds a multi-tool procedure. The
  monthly review's order of calls, months and write-up was never in step 09's descriptions; it is
  new in the skill. What the descriptions hold stays, because a client without skills reads only
  them (R11):
  - what each tool does, its limits and units: get_sales_summary's months and `limit`, list_orders'
    filters and pages, create_order's 1 to 20 lines;
  - when to confirm first: create_order, remove_member, update_company_settings and
    update_company_playbook;
  - which of two tools fits one request: get_sales_summary or list_orders, create_order or
    open_order_form. Each is a choice for one call, not a procedure;
  - describe_schema's hint to check which months have data before answering about "last month".
    It says when to use that tool; the skill says what "last month" means.
  - update_company_playbook's "load the company-playbook skill first", which keeps a list call from
    dropping entries by mistake.
  The contract test pins every description, and it passed after T021, as did the strict-input
  test; the screens' tests passed in T005. NOTES.md will say that no move was needed.)
- [X] T027 [US6] If T026 changed the skill's text, raise its `metadata.version` and rerun T011.
  (Done 2026-12-08: T026 changed nothing, so the skill's text and its version "1.0.0" stay.)

---

## Phase 9: User Story 7 - Live in Claude and ChatGPT, with support recorded (P4)

**Goal**: the step runs live, both clients are checked, and the support status is recorded.
**Independent test**: spec.md User Story 7.

- [X] T028 [US7] Ask the learner one question for the live setup (research R12), listing what will
  be created. Then wait for the yes.
  (Done 2026-12-08. The first question named the resources and wasn't understood; asked again by
  what it does ("put step 10 on the internet, with new free things in your Cloudflare and Neon
  accounts"), the learner said yes to the whole live setup.)
- [X] T029 [US7] Count the D1 databases and the Neon branches. If either is at the free plan's 10,
  stop and show the options in `docs/costs-and-cleanup.md`.
  (Done 2026-12-08: 6 D1 databases, and 10 Neon branches, the free plan's limit. The learner asked
  Claude to make room itself, so Claude deleted `step-06-dev`: a development branch with no child
  branch, which no live step uses. `dev` and `step-08-dev` are the other leaf development branches.)
- [X] T030 [US7] Create the Neon branch `step-10` from `step-09` with neonctl.
  - Write its owner connection string to the git-ignored `.env.live` without printing it.
  - Confirm `tenant_saffron` exists.
  - Run `npm run db:migrate:all:live`, so 0015 reaches the shared database and Saffron's.
  (Done 2026-12-08: `step-10` from `step-09`, with `neondb` and `tenant_saffron`. Both owner
  connection strings went into `.env.live` (git-ignored, direct host) without being printed.
  `db:migrate:all:live` applied 0015 to both databases; each now has the same 15 migrations.)
- [X] T031 [US7] Create:
  - the D1 database `learn-mcp-step-10-auth`, with the sign-in migrations applied remotely;
  - the KV namespace;
  - the two Hyperdrive configurations, with caching off.
  (Done 2026-12-08: D1 `learn-mcp-step-10-auth`, with its two sign-in migrations applied
  remotely; KV `learn-mcp-step-10-cache`; `db:connector:live` gave stockroom_app a new password on
  `step-10` and created `learn-mcp-step-10` and `learn-mcp-step-10-saffron`, caching disabled. All
  four IDs are in `wrangler.jsonc`.)

  Write their IDs in `wrangler.jsonc`.
- [X] T032 [US7] Set `BETTER_AUTH_SECRET` with `wrangler secret put` (a new value, never printed).
  Run `npm run deploy`, and record the version, the size and the start-up time.
  (Done 2026-12-08: a new `BETTER_AUTH_SECRET`, never printed. Deployed after review round 1's
  fixes and a green suite: version ad7b55aa-8f8b-4f90-82c6-5787df618467, 5,550.27 KiB (gzip
  1,143.23 KiB), start-up 263 ms. Without a token, `/mcp` answers 401, and steps 07 to 09 still
  answer.)
- [X] T033 [US7] Sign up the made-up people (passwords only through serve-once) and create the
  companies. Then run `db:seed:live`, `db:tenant:saffron:live` and `embed:live`, as in step 09.
  (Done 2026-12-08, with step 09's scratchpad helpers: a made-up admin and member for each
  company. The shared company got the demo sales (200 orders). Saffron's database already had
  its 202 orders from the step-09 branch, so only D1 changed. `embed:live` loaded both companies'
  policies, and the shared company's 27 product descriptions. Each admin then set a different
  playbook through `update_company_playbook`.)
- [X] T034 [US7] Check the live `/mcp` by script with `SkillsClient`, as a member and an admin of
  both companies:
  - list, get and read both skills, and verify the digests;
  - `cacheScope` is `private`;
  - other companies' addresses are not found;
  - a member is refused by `update_company_playbook`.
  (Scripted part done 2026-12-08, all checks passing for all four people: both skills listed,
  got and read; every digest verified; every answer `ttlMs: 0`, `private`; the shared skill
  byte for byte the local SKILL.md; ten other-company addresses each -32602 from `skills/get`,
  with nothing of the other playbook from `resources/read`; a member refused by
  `update_company_playbook`, with the digest unchanged. The MCP Inspector wasn't used: the script
  reads both files through the same `skill://stockroom/{+path}` template as each of the four
  people, and claude.ai read both files live in T035; NOTES.md says how to open the template in
  the Inspector.)

  Then read both files in the MCP Inspector.
- [X] T035 [US7] Connect the live server in claude.ai (and Claude Desktop if available) and in
  ChatGPT, as made-up people of two companies.
  - As each admin, set a different playbook.
  - Run the prompts of quickstart section 5.
  - Record:
    - whether each skill was used, and how that was confirmed;
    - the approval asked for, and again after a change;
    - each client's support status, from the matrix and the README, with the date.
  - Save `claude.png` and `chatgpt.png`, cropped to the chat.
  (Done 2026-12-08, proved with `wrangler tail`. claude.ai, as the shared admin and then Saffron's
  member: `skills/list` on connect, both skills in the chat's plugin menu, "Loaded … skill" in each
  chat, and 9 `skills/get`, 7 skill file reads and 11 tool calls in the log; the playbook skill
  before every change, the review skill for prompts 1 and 2, the member refused, no approval asked
  (permission mode Auto). ChatGPT, as Saffron's admin and then the shared member: "Skills aren't
  available for this account", no skills call in the log, 7 tool calls; it asked "Allow once"
  before each playbook change, again after a change, and for the member's refused attempt. Found:
  ChatGPT's memory carried Saffron's revenue target into the shared member's chat, with no server
  call (NOTES.md, Tenant isolation). Claude Desktop wasn't tried. Screenshots: `claude.png`, both
  skills and the chart; `claude-playbook.png`; `chatgpt.png`, ChatGPT's skills note.)

---

## Phase 10: Polish & Cross-Cutting

- [X] T036 [P] Create `.github/workflows/step-10-skills.yml` from step 09's workflow, for the step
  10 folder, with `build:skills` (research R13).
  (Done 2026-12-08: step 09's workflow with the step 10 folder and name. `npm run typecheck` and
  `npm test` both run `build:skills` first, so nothing else changed. It first runs when the learner
  pushes.)
- [X] T037 Write `NOTES.md`, starting with the live `/mcp` URL, then:
  - how to run and test;
  - the two skills and where they live;
  - the support status, with dates;
  - the prompts and their results;
  - the scripted and Inspector checks;
  - the tools-and-skills review;
  - the known limits (plan.md);
  - the checklist's status;
  - a place for the learner's defence video link;
  - a place for the learner's Reflection.
  (Done 2026-12-08: NOTES.md has each part, with a place for the defence video link and the
  Reflection, which stay the learner's.)
- [X] T038 Round 1 of the end-of-step review: a second Claude agent, read-only. Fix its findings,
  tests first.
  (Done 2026-12-08. No cross-tenant leak was found. Fixed, each test first: the answer quotes old
  and new list entries; a per-company advisory lock serializes saves, even a company's first two;
  read transactions run at REPEATABLE READ, so a read sees one moment; every bidirectional control
  and the tag characters are refused. Recorded only: the input is checked before the role, FR-005
  is amended, the 16 KB worst-case size, and the `..` read. After the fixes: 60 Workers files
  (880 tests), 11 Node files (121 tests) and the type check pass; a first full run was stopped for
  low memory, so the rest ran in the foreground.)
- [X] T039 Round 2: Codex CLI, review only, on a copy without secrets, with the learner's yes. Fix
  its findings, tests first. (2026-12-08: one low finding, that the table doesn't keep positions
  gap-free; answered with a data-model note and a test, with no code change. NOTES.md, "Review
  rounds".)
- [X] T040 Run the suite and the type check one last time. If code changed after T032, redeploy
  with the learner's yes and re-check one live call. (No server code changed after the deploy: the
  whole suite, 60 Workers files and 11 screen files, passed on that code just before it. After
  round 2 only a test was added; its file (34 tests) and the type check pass. No redeploy.)
- [X] T041 Add "Changed while building" notes to every design file that changed, and mark every task
  here `[X]`. (research.md, plan.md and data-model.md have the live check's and round 2's notes;
  T042 to T044 are marked as the learner answers.)
- [X] T042 Write the Reflection from the learner's own choices. Offer options only, because the
  Reflection is theirs. (2026-12-08: the learner picked "one address, separate data", "low memory
  on the computer" and "Durable Objects".)
- [X] T043 Remind the learner that step 10 is a milestone: the project defence video is theirs to
  record, and `NOTES.md` keeps a place for its link. (Reminded on 2026-12-08; the video waits.)
- [X] T044 Hand off (2026-12-08: the learner asked Claude to merge the bootcamp's new commits,
  commit, tag `step-10-done` and push to the fork):
  - check the fork is synced;
  - list the files to commit, with no secrets or zero-byte files among them;
  - ask the learner who commits, tags `step-10-done` and pushes.

---

## Dependencies

- **Phases**:
  1. Setup (T001 to T005).
  2. Foundational (T006 to T010).
  3. US1 (T011, T012).
  4. US2 (T013 to T018).
  5. US3 (T019 to T021).
  6. US4 (T022, T023), which needs US2's rendering and US3's rules.
  7. US5 (T024, T025), which needs US2 and US3.
  8. US6 (T026, T027), which needs US1.
  9. US7 (live).
  10. Polish.
- **Within US7**: T030 and T031 write the IDs and connection strings that T032 deploys. T033 needs
  the deploy, and T034 and T035 need T033.

## Parallel Examples

These can be written in parallel:

- T007 and T008;
- T011 beside T013 and T015;
- T017 beside T019;
- T036 beside any phase.

Test runs themselves never run in parallel.

## Implementation Strategy

1. **MVP**: Setup, Foundational and US1. The shared skill is served and verified, and its tests
   pass.
2. Then the per-company playbook and its cross-tenant suite (US2), the admin tool (US3), and the
   quoting and digest checks (US4, US5).
3. Then the tools-and-skills review (US6).
4. Then the live setup, both clients and the reviews.

## Requirement Coverage

| Requirement | Tasks |
| --- | --- |
| FR-001 to FR-003 | T002 to T005, T030 to T033, T044 |
| FR-004 | T007, T010, T011 |
| FR-005, FR-006 | T011, T012 |
| FR-007 | T008, T009, T012, T024, T027 |
| FR-008, FR-010 | T016 to T018 |
| FR-009 | T010, T011, T017 |
| FR-011 | T015, T016, T022, T023 |
| FR-012 | T024, T025 |
| FR-013 to FR-015 | T019 to T021 |
| FR-016 | T013, T014 |
| FR-017, FR-018 | T026, T027 |
| FR-019 | T011, T013, T017, T019, T022, T024 |
| FR-020 | T036 |
| FR-021, FR-023 | T028 to T035 |
| FR-022 | T035, T037, T042, T043 |
