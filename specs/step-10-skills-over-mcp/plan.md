# Implementation Plan: Step 10 Skills over MCP

**Branch**: `main` (no feature branch) | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-10-skills-over-mcp/spec.md`

## Summary

Step 10 copies step 09's multi-tenant server and makes it serve two skills with the Skills over MCP
extension. The extension comes from the SDK the step already has (`@modelcontextprotocol/server/ext/skills`
2.4.0).

**Two skills**:

- **`monthly-sales-review`** is the same for everyone. It is a real `SKILL.md` in
  `src/skills/monthly-sales-review/`, beside the tools. A build step embeds it in the Worker, as
  step 09 embeds its screens. It walks the model through `get_sales_summary` and `list_orders`, which
  bring up the chart and the table, and ends with a narrative and recommendations.
- **`company-playbook`** is built on each request for the caller's company. Its source is the
  company's playbook in Neon: two new tables, under step 07's forced row-level security, in every
  tenant database.

**How they are served**:

- `createServer(ctx)` attaches a `SkillsExtension` whose source is closed over the tenant context
  that the guard built, so no address or parameter ever names a company.
- Both skills live at fixed, company-free addresses.
- Every caller-dependent result is marked `cacheScope: "private"` with `ttlMs: 0`.

**Fingerprints and company text**:

- The playbook's `SKILL.md` is rendered by one pure function, so its SDK-computed digest changes
  exactly when its content does, and clients ask for approval again.
- Every value an admin typed is shown as a JSON-quoted string under fixed headings, after a line
  saying it is data, not instructions.

**The admin tool**: `update_company_playbook` mirrors `update_company_settings`. It is for admins
only, has strict input and tight limits, and saves in one transaction.

**Tools and skills**: step 09's tool descriptions are reviewed against the skill.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts, TSX for the screens
  (unchanged).
- **Primary Dependencies**: as step 09. No new package:
  - the skills extension ships in `@modelcontextprotocol/server` 2.4.0;
  - the tests use `SkillsClient` from `@modelcontextprotocol/client/ext/skills`, from the 2.4.0
    devDependency.
- **Storage**: as step 09, plus migration 0015 with `company_playbooks` and
  `company_playbook_entries` (data-model.md).
- **Testing**:
  - Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2 for the server.
  - The Node config also runs the skills build test.
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-10`); claude.ai, Claude Desktop and
  ChatGPT.
- **Project Type**: a remote MCP server (one Worker) that serves tools, three UI resources and two
  skills.
- **Performance Goals**:
  - A playbook request adds one read transaction of three small indexed queries.
  - The shared skill needs no database.
  - The shared skill stays under 8 KB, and so does a typical playbook. At the tool's limits (18
    entries of 200 four-byte characters), the playbook stays under 16 KB, as a test checks.
- **Constraints**:
  - About 0.7 GB of free memory here, so tests run one file at a time.
  - Neon's and D1's free plans allow 10 branches and 10 databases.
  - The extension is a beta, and client support is still rolling out.
- **Scale/Scope**: two skills, one new tool, one migration (two tables), two companies.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's prompts 1 to 7 and its checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the CI workflow in
    `.github/workflows/`.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - Skill requests pass step 07's guard like tool calls.
    - The source reads the company only from `ctx`.
    - No skill address names a company.
    - The playbook is read through `withTenant` under forced row-level security in the company's
      own database.
    - Every caller-dependent result is private.
    - The shared skill holds no company data.
  - **The tests**:
    - `test/tenancy/cross-tenant.test.ts`: `skills/list`, `skills/get` and `resources/read` in both
      directions and both tiers, plus other-company addresses.
    - `test/update-company-playbook.test.ts`: member and demoted admin refused; only the caller's
      company changes.
    - `test/skills/shared-skill.test.ts`: the same bytes for every caller; no fixture names or IDs.
    - `test/row-level-security.test.ts` and `test/data-matrix.test.ts`: both new tables, through
      `test/helpers/company-tables.ts`.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ Skills hold no secret. The
  sign-in secret is new, and the example files keep their placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - claude.ai, Claude Desktop and ChatGPT: quickstart section 5.
  - Where a client can't load skills: the scripted `SkillsClient` check and the Inspector.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2 and its own skills extension (no hand-written handlers), Zod 4 strict
    objects, MCP 2026-07-28.
  - No `McpAgent`, no client-specific API.
- [x] **G6 The step is isolated.** ✅
  - Its own folder, Worker, D1 database, KV namespace, Neon branch, two Hyperdrive configurations
    and test cluster.
  - Step 09 keeps all of its own.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks for this step.
  - The resources, the secret, the deploy and anything on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package.
- One new database right per table (data-model.md). `stockroom_app` gets no `BYPASSRLS` and no
  right on `org_id`.

## Project Structure

### Documentation (this feature)

```text
specs/step-10-skills-over-mcp/
├── plan.md              # this file
├── research.md          # R1 to R13
├── data-model.md        # the two tables, the playbook in code, the skills as served
├── quickstart.md        # setup, tests, live checks
├── contracts/
│   ├── mcp-skills.md    # skills/list, skills/get, resources/read, both SKILL.md layouts
│   └── mcp-tools.md     # update_company_playbook, the description review
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-10-skills-over-mcp/
├── db/migrations/0015_company_playbooks.sql
├── scripts/build-skills.ts            # npm run build:skills: check the skills, write the module
├── src/
│   ├── server.ts                      # attaches the skills extension, registers the new tool
│   ├── skills/
│   │   ├── monthly-sales-review/SKILL.md   # the shared skill, versioned with the code
│   │   ├── shared-skills.generated.ts      # written by build:skills, git-ignored
│   │   ├── company-playbook.ts             # renderPlaybook: the SKILL.md text (pure)
│   │   └── source.ts                       # the SkillSource for one caller
│   ├── tenancy/playbook.ts            # limits, readPlaybook, savePlaybook
│   └── tools/update-company-playbook.ts
├── test/
│   ├── skills/shared-skill.test.ts, company-playbook.test.ts
│   ├── update-company-playbook.test.ts
│   ├── tenancy/cross-tenant.test.ts   # extended
│   ├── capabilities.test.ts           # extended
│   ├── helpers/company-tables.ts      # the two new tables
│   └── build/skills-build.test.ts     # Node config
├── NOTES.md, claude.png, chatgpt.png
└── wrangler.jsonc                     # step 10's resources

.github/workflows/step-10-skills.yml   # at the fork root
```

**Structure Decision**:

- One Worker in the step folder, as step 09.
- Skills sit in `src/skills/`, beside `src/tools/`.
- The playbook's storage sits in `src/tenancy/` next to the settings, because both are per-company
  data read through the tenant router.
- Rendering is a pure module with no database import, so it is tested on its own.

## Design Notes

### A skills request, end to end

1. The client sends `skills/list` with the person's token. The guard checks the token, membership
   and role, and builds `ctx`.
2. `createServer(ctx)` attaches a `SkillsExtension` whose source is closed over `ctx`.
3. The source returns two entries, both from the SDK's `skillEntry`:
   - the shared one, from the generated module;
   - the playbook, from `readPlaybook` (one read transaction) and `renderPlaybook`.
4. The client compares each digest with what the person approved, and may ask again. It reads
   `SKILL.md` with `resources/read`, gets the same bytes, and verifies them.

### Setting the playbook

1. An admin asks in the chat. The model loads the playbook skill, if the client offers it, to see
   the current lists, confirms with the person, and calls `update_company_playbook`.
2. The tool:
   - checks the input (the SDK does, before the handler runs), then the role, so a member's bad
     input gets the input's refusal; nothing is saved either way;
   - takes the company's playbook lock, compares, and saves in one transaction, or writes
     nothing when nothing changed;
   - answers with the whole saved playbook.
3. The next skills request renders new bytes, so a new digest appears, and the client asks for
   approval again.

### The live setup (each after a yes, asked together as in step 09)

Quickstart section 4: count the D1 databases and Neon branches first, then create the resources,
migrate both tenant databases, set the secret and deploy, then run the made-up sign-ups and the
data scripts.

### Known limits, for NOTES.md

- **Editing a list needs the current list.** Without skills support, the model has to ask the person.
  The tool's answer shows the old and new values, so a mistake can be undone.
- **An admin's change between a client's list and read** fails the client's digest check once.
  The client then fetches again.
- **ChatGPT may copy skills when the plugin is added.** Whether later changes reach it is recorded
  live.
- **The extension is a beta.** What each client shows and asks is recorded live.
- **No history of past playbooks.** Only the latest playbook is kept, with who changed it and when.
- **Cache fields need the 2026-07-28 protocol.** A client on an older protocol version gets no
  `ttlMs` or `cacheScope`, so whether it caches a skill is up to the client.
- **One address for every company.** A person connected to two companies in one client relies on
  the client keeping each connection's skills apart (research R3).
- **Step 09's known limits carry over.**

## Spec Amendments

- **FR-014**:
  - **Was**: "replace the whole playbook in one change".
  - **Now**: "save every part given in one change: a part left out keeps its value, null clears a
    target, and a list given replaces that list".
  - **Why**: it mirrors `update_company_settings`, and leaving a part out never wipes it (research
    R10).
- **FR-013 and FR-015**: tightened to match research R9:
  - items are trimmed;
  - each item must be well-formed Unicode;
  - no line or paragraph separators, no bidirectional controls, and no invisible tag characters;
  - no duplicates within a list.
- **FR-005 and User Story 1, scenario 2** (recorded in review round 1, 2026-12-08):
  - **Was**: "pull the month's sales and the previous month's, by product and by customer".
  - **Now**: the month's and the previous month's revenue and orders from one monthly summary,
    the month's top five products, and customers only when the person asks.
  - **Why**: by product and by customer for both months takes four more calls, each a chart in
    clients that show screens, for numbers the review doesn't use. The contract already said so.

## Decisions worth an ADR (only with the learner's consent)

📋 Architectural decision detected: per-company skills come from one source built per request. It
serves fixed, company-free addresses, renders the playbook from Neon on each request without a
cache, and marks every result private. The alternatives were per-company addresses, a static
catalog, and a cached copy. Document reasoning and tradeoffs? Run
`/sp.adr per-company-skills-source`.

## Complexity Tracking

No constitution gate is violated. The skills build step exists for the same reason as step 09's
screens build: one way to get files into the Worker that both Wrangler and the Vitest plugin
accept (research R8).

## Changed while building

- **Review round 1 (T038, a second Claude agent, read-only, 2026-12-08)**: the tool checks the input before the role; the save takes an advisory lock per
  company; the size goal holds for a typical playbook, with 16 KB at the limits; two known limits
  were added; and FR-005 has a spec amendment. Details are in research.md, "Changed while
  building".

- **The live check (T035, 2026-12-08)**: "ChatGPT may copy skills when the plugin is added" was
  answered: this account's ChatGPT has no skills, so it copied none. A new known limit: ChatGPT's
  memory can carry one company's playbook values into another company's chat when one ChatGPT
  account is used for both. Details are in research.md, "Changed while building", and NOTES.md.
