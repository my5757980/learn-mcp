# Tasks: Step 11 Per-User State with Durable Objects

**Input**: Design documents from `specs/step-11-durable-objects/` (plan.md, spec.md, research.md,
data-model.md, contracts/, quickstart.md)

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
10.

- Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once.
- The screens' tests run in Node with `vitest.widgets.config.ts`, as in step 10.

**Paths**: relative to `step-11-durable-objects/`, unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US6).

---

## Phase 1: Setup

- [X] T001 Check, read-only, that step 10 is committed, tagged and pushed: `git status`, `git log`,
  and the `step-10-done` tag on the fork.
  (Done 2026-12-08: the HEAD is e874341 "step-10: Skills over MCP", tagged `step-10-done`, and the tag is on the fork.)
- [X] T002 Copy step 10 into `step-11-durable-objects/`, following AGENTS.md "Copying a step":
  - Copy source and config only. Leave out README.md, NOTES.md, the screenshots (`claude.png`,
    `chatgpt.png`, `claude-playbook.png`), `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`,
    `.env*` (but keep `.env.example` and `.dev.vars.example`) and the generated modules.
  - Rename step 10's identifiers to step 11's: the Worker name, `package.json`, the server's name
    (`src/server.ts`, `test/smoke.test.ts`), `BETTER_AUTH_URL`, the Hyperdrive configuration names
    (`db/connector.ts`, `test/connector-password.test.ts`), the sign-in database name
    (`scripts/dedicated-tenant.ts`), the test client's name (`test/helpers/mcp-client.ts`), the
    branch names in the scripts' comments and example files, and the test cluster folder
    `learn-mcp-step-11-pg`. Keep references to `specs/step-10-skills-over-mcp/` and "Step 10:"
    comments: they say where and when a feature was designed.
  - Give the tests their own Postgres port, 54335, in `test/global-setup.ts`, `vitest.config.ts` and
    the comment in `test/hyperdrive-binding.test.ts`.
  - Set `compatibility_date` to today in UTC (2026-12-08). If the installed runtime refuses that
    date, keep the latest date it runs and record why, as step 10 did.
  - Keep the resource IDs in `wrangler.jsonc` as placeholders until T038.
  (Done 2026-12-08: 219 files copied and compared byte for byte, then the renames changed 20 of them. `compatibility_date` stays 2026-12-06: the installed workerd is still 1.20261129.1, which runs no later date, as recorded in step 10.)
- [X] T003 Run `npm install`. No package is added (plan, Technical Context).
  (Done 2026-12-08 with `npm ci` from the npm cache: wrangler 4.170.0, workerd 1.20261129.1, `@cloudflare/vitest-plugin` 1.10.2. The lockfile differs from step 10's only in the name. A first run stopped when the session ended, so it was run again from the start.)
- [X] T004 Write the git-ignored files, without printing either value:
  - `.env.test`, with `PG_BIN` as in step 10;
  - `.dev.vars`, with a new `BETTER_AUTH_SECRET`.
  (Done 2026-12-08: both written without printing a value; the root .gitignore covers both.)

  Check that git ignores both.
- [X] T005 Run `npm run typecheck`, then every test file, one at a time
  (`find test -name "*.test.ts*"`). All of step 10's tests must pass before anything new is added
  (FR-002).
  (Done 2026-12-08: the type check passes, and `worker-configuration.d.ts` is the same as step 10's. The 60 Workers test files ran in six sequential runs of ten (881 tests), and the 11 Node files in one run (121 tests). All passed.)

---

## Phase 2: Foundational (blocks every story)

- [X] T006 Confirm the installed runtime and plugin API against research R1 to R4 and R12:
  - `DurableObject` from `cloudflare:workers`, `ctx.storage.kv` (`get`, `put`, `delete`),
    `setAlarm`, `getAlarm`, `deleteAlarm`, and `DurableObjectNamespace.getByName`, in the generated
    `worker-configuration.d.ts`;
  - `runInDurableObject` and `runDurableObjectAlarm` exported by `cloudflare:test` in the installed
    `@cloudflare/vitest-plugin` 1.10.2.
  (Done 2026-12-08: every name is in the generated types and in the plugin's `cloudflare:test` types. The plugin also has `evictDurableObject`, which the tests use to show that a draft survives eviction.)

  Record anything that differs under "Changed while building" in research.md.
- [X] T007 Add the object to `wrangler.jsonc` (research R1): `durable_objects.bindings` with
  `{ "name": "USER_STATE", "class_name": "UserState" }`, and `migrations` with
  `{ "tag": "v1", "new_sqlite_classes": ["UserState"] }`. Run `npm run typecheck` to regenerate
  `worker-configuration.d.ts`, and check that `Env` has `USER_STATE`.
  (Done 2026-12-08: the binding and migration `v1` are in `wrangler.jsonc`, and the regenerated types give `Env` the field `USER_STATE: DurableObjectNamespace<UserState>`.)
- [X] T008 Write `test/state/user-state.test.ts` (failing first), its first part (research R2):
  - `userState(ctx)` names the object `org:<orgId>:user:<userId>`;
  - the same person ID in two companies gets two different object IDs;
  - the same context twice gets the same object.
  (Done 2026-12-08: five tests, failing first (the module didn't exist).)
- [X] T009 Write `src/state/user-state.ts` (the `UserState` class, empty for now),
  `src/state/user-state-client.ts` (`userState(ctx, namespace = env.USER_STATE)`, the only
  `getByName`), and export `UserState` from `src/index.ts`, so T008 passes.
  (Done 2026-12-08: the five tests pass.)

**Checkpoint**: the type check passes, the object is bound, and T008 passes.

---

## Phase 3: User Story 1 - A rep builds an order over several messages (P1) 🎯 MVP

**Goal**: a person sets a customer and adds lines over several calls, and sees the draft with names,
current prices and an estimate.

**Independent test**: spec.md User Story 1.

- [X] T010 [P] [US1] Write `test/state/draft.test.ts` (failing first), for the pure rules
  (data-model.md, research R8):
  - setting and replacing the customer (`customer` change, old and new);
  - a new product appended (`added`), a product already there given the new quantity (`quantity`);
  - more than 20 lines refused, with the current count and the new products;
  - clearing named products (`removed`, `not_in_draft`) and the whole draft;
  - a draft with no lines and no customer becomes no draft.
  (Done 2026-12-08: 16 tests, failing first. A whole-draft clear also reports the customer it removed, as a `customer` change to null, so `DraftChange` allows `to: null` (data-model.md updated).)
- [X] T011 [US1] Write `src/state/draft.ts` (types and pure functions, rules from
  `src/shared/order-rules.ts`), so T010 passes.
  (Done 2026-12-08: the 16 tests pass.)
- [X] T012 [US1] Extend `test/state/user-state.test.ts` (failing first): `getDraft`, `addToDraft` and
  `clearFromDraft` through the stub (contracts/user-state.md); viewing doesn't change `updated_at`.
  (Done 2026-12-08: seven tests, failing first, including one that evicts the object with `evictDurableObject` and finds the draft still in storage.)
- [X] T013 [US1] Add `getDraft`, `addToDraft` and `clearFromDraft` to `src/state/user-state.ts`, each
  doing its storage work synchronously with `ctx.storage.kv` (research R4), so T012 passes.
  (Done 2026-12-08: the object's 12 tests and the rules' 16 pass together (28).)
- [X] T014 [P] [US1] Write `test/draft-tools.test.ts` (failing first), as a made-up member of a shared
  company and of the dedicated company (contracts/mcp-tools.md):
  - `add_to_draft` with a customer, then lines in two more calls, each answer listing what changed;
  - `view_draft`: names, today's catalog prices, line totals, the estimate and the currency;
  - a customer or product that isn't the company's is refused with `create_order`'s wording, and the
    draft is unchanged;
  - a 21st product is refused;
  - `clear_draft` with codes, then with none; `view_draft` then says the draft is empty;
  - an admin can use the tools too (FR-013).
  (Done 2026-12-08: 12 tests in both tiers, failing first ("Tool add_to_draft not found"). The 21-line refusal is tested in a company given 21 more products, because fixture A has four.)
- [X] T015 [US1] Write `src/sales/drafts.ts`: `describeDraft(db, draft)` reads the customer and the
  lines' names and catalog prices in the caller's company (research R9), with fixed `sql` queries
  beside the order queries. Add the new queries wherever `test/query-check.test.ts` lists queries.
  (Done 2026-12-08: `DESCRIBE_DRAFT_LINES` and `describeDraft`, plus `missingFromCompany`, which gives create_order's own `NotFoundError`. `test/query-check.test.ts` runs `describeDraft` with the rules on and off, for customers 1, 9 and 99 and a missing product: 72 tests pass.)
- [X] T016 [US1] Write `src/tools/draft-view.ts`: the `DraftView` and `DraftChange` output schemas
  (Zod 4 strict objects) and the text summary, with company text shown through `asData`.
  (Done 2026-12-08: the schemas, the texts, and two shared answers: the object can't be reached, and a sentence added to an error.)
- [X] T017 [US1] Write `src/tools/add-to-draft.ts`, `src/tools/view-draft.ts` and
  `src/tools/clear-draft.ts` with the descriptions, inputs and annotations of contracts/mcp-tools.md,
  and register them in `src/server.ts`, so T014 passes.
  (Done 2026-12-08: the 12 tests pass, and the type check passes. `add_to_draft` is marked destructive, not as contracts/mcp-tools.md first said: it may replace the customer or a quantity, as `update_company_settings` overwrites values (contract updated).)

**Checkpoint**: a draft is built, shown and cleared over several calls, in both tiers.

---

## Phase 4: User Story 2 - The rep sends the draft as a real order (P1)

**Goal**: `submit_draft` records exactly one order from the draft and clears it only after the save.

**Independent test**: spec.md User Story 2.

- [X] T018 [US2] Extend `test/state/user-state.test.ts` (failing first), for the two-step send
  (contracts/user-state.md, research R10):
  - `beginSend` refuses an empty draft, one without a customer and one without lines;
  - a second `beginSend` is `busy`; one after 60 seconds (the mark's time moved back with
    `runInDurableObject`) is `interrupted`, removes the mark and refuses once;
  - `finishSend` with the token clears the draft, and with another token changes nothing;
  - `abortSend` keeps the draft;
  - `addToDraft` and `clearFromDraft` are refused while a send is under way.
  (Done 2026-12-08: nine tests, failing first (the methods didn't exist), including one where a send outlives its mark and `finishSend` leaves the draft alone.)
- [X] T019 [US2] Add `beginSend`, `finishSend` and `abortSend` to `src/state/user-state.ts`, and the
  "being sent" refusal to `addToDraft` and `clearFromDraft`, so T018 passes.
  (Done 2026-12-08: the object's 21 tests pass. A mark older than 60 seconds no longer blocks changes, and `finishSend` clears only while its own mark lasts (contracts/user-state.md).)
- [X] T020 [US2] Extend `test/draft-tools.test.ts` (failing first):
  - a two-line draft is sent: one new order with exactly those lines at catalog prices, the
    company's next number, the person from the token; the draft is then empty, and `list_orders`
    shows the order first;
  - an incomplete draft is refused, naming what is missing;
  - an `order_date` after today is refused before anything is marked;
  - two simultaneous `submit_draft` calls record exactly one order (SC-006);
  - with a failing save (through `sendDraft` with a stand-in save): not found and database
    unreachable keep the draft and say so; an unknown outcome keeps it and says to check
    `list_orders`; a save that succeeds while the clear fails is still a success, with the note.
  (Done 2026-12-08: 19 tests, failing first ("Cannot find module '../src/tools/submit-draft'"), in both tiers, plus `sendDraft` with stand-in saves for each failure and for the commit time.)
- [X] T021 [US2] Write `src/tools/submit-draft.ts`, with an exported `sendDraft(state, save)` that
  the tool calls with `create_order`'s own steps (`readSettings`, then `createOrder` in one write
  transaction) and `failedOrderResult`, and register it in `src/server.ts`, so T020 passes.
  (Done 2026-12-08: the file's 31 tests pass, and `test/create-order.test.ts` (24) and `test/db-errors.test.ts` (4) still pass after create_order's steps moved into `saveOrder`, `savedOrderResult` and `futureDateRefusal`. A save still running 40 seconds after the send began is rolled back before COMMIT (`COMMIT_WITHIN_MS`), because db.ts's limits allow a save longer than the mark's 60 seconds (research R10).)

**Checkpoint**: a draft becomes exactly one order, and every failure keeps it.

---

## Phase 5: User Story 3 - Each person's state stays their own (P1)

**Goal**: no person or company ever reaches another's draft, in either tier.

**Independent test**: spec.md User Story 3.

- [X] T022 [US3] Add valid arguments for the four new tools to `test/helpers/tool-arguments.ts`, so
  the tests that loop over every tool include them.
  (Done 2026-12-08: the four tools' valid arguments are in. `submit_draft` is left out of the strict-input test's valid calls, as `create_order` is: a valid call would save an order.)
- [X] T023 [US3] Extend, failing first where they don't already cover the new tools:
  - `test/strict-inputs.test.ts`: each new tool refuses `org_id`, `user_id` and a name;
  - `test/contract.test.ts`: each new tool's annotations (FR-014);
  - `test/capabilities.test.ts`: the four tools are listed to members and admins.
  (Done 2026-12-08: `test/contract.test.ts` failed first on the tool list, the annotation table and the allowed inputs (3 failed), then passed (50, with a new block for the draft tools' outputs and descriptions); `test/capabilities.test.ts` lists the 21 tools to members and, in a new test, to an admin (5 pass); `test/strict-inputs.test.ts` refuses a `store` or `object_name` on each draft tool, and an extra field changes no draft and saves no order (49 pass).)
- [X] T024 [US3] Extend `test/tenancy/cross-tenant.test.ts` (failing first), in both directions and
  both tiers (FR-023, SC-002):
  - one company's draft never shows in the other's `view_draft`;
  - the same person ID in two companies builds two different drafts;
  - `add_to_draft` refuses the other company's customer and product codes;
  - two people in one company each see only their own draft;
  - a person removed from a company is refused by the draft tools on the next call.
  (Done 2026-12-08: attempts 15 to 18, in both directions, and attempt 8 now also names the other admin's own object (`store`). They passed at once, because the isolation was built in User Stories 1 and 2. To check they can fail, the object's name was changed for one run to leave out the company: attempt 15 failed in both directions, and the file was restored byte for byte (`cmp`).)
- [X] T025 [US3] Fix whatever T022 to T024 find, then run the three changed files and the
  cross-tenant suite, one at a time.
  (Done 2026-12-08: nothing to fix. Run one at a time: contract (50), capabilities (5), strict-inputs (49) and the cross-tenant suite (42) all pass.)

**Checkpoint (MVP)**: User Stories 1 to 3 pass, and the cross-tenant suite passes.

---

## Phase 6: User Story 4 - No one can make more than 20 changes a minute (P2)

**Goal**: every write tool takes a slot first; 20 in any 60 seconds per person per company.

**Independent test**: spec.md User Story 4.

- [X] T026 [P] [US4] Write `test/state/limit.test.ts` (failing first), for `takeSlot` (research R5):
  - 20 accepted, the 21st refused with a wait from 1 to 60 seconds;
  - 20 times from 59 seconds ago: refused with 1 second; from 60 or 61 seconds ago: accepted;
  - old times dropped, never more than 20 kept, and a refusal keeps the times as they were.
  (Done 2026-12-08: nine tests, failing first (the module didn't exist).)
- [X] T027 [US4] Write `src/state/limit.ts`, so T026 passes.
  (Done 2026-12-08: the nine tests pass. A slot frees when the change 20th from the newest leaves the window, so the rule stays exact even for a list longer than 20.)
- [X] T028 [US4] Extend `test/state/user-state.test.ts` (failing first): `takeWriteSlot` accepts 20,
  then refuses with `retryAfterSeconds`; a refusal stores nothing.
  (Done 2026-12-08: three tests, failing first: 20 accepted then a wait, a refusal leaves `recent_writes` exactly as it was, each person in each company counted alone, and a slot again once the stored times are a minute old.)
- [X] T029 [US4] Add `takeWriteSlot` to `src/state/user-state.ts`, so T028 passes.
  (Done 2026-12-08: the object's 24 tests pass.)
- [X] T030 [US4] Write `test/write-limit-tools.test.ts` (failing first), as made-up people of both
  tiers (FR-015 to FR-019, SC-003):
  - 25 simultaneous `add_to_draft` calls by one person: exactly 20 accepted, 5 refused, each ending
    "Try again in N second(s)." with N from 1 to 60;
  - with the limit used up, every tool from `tools/list` whose `readOnlyHint` is false is refused
    with that text and changes nothing, and every read-only tool still answers;
  - another person in the same company, and the same person in another company, are not affected;
  - a malformed call isn't counted;
  - with an object that can't be reached (`refuseOverLimit` given a namespace whose calls fail), the
    write is refused with "couldn't be checked" and a reference.
  (Done 2026-12-08: ten tests in both tiers, failing first ("Cannot find module '../src/tools/write-limit'"). With the limit used up, an admin's valid calls to the nine write tools are all refused and change nothing, and every read-only tool still answers.)
- [X] T031 [US4] Write `src/tools/write-limit.ts` (`refuseOverLimit`), and make it the first line of
  the nine write tools' handlers: `add_to_draft`, `clear_draft`, `submit_draft`, `create_order`,
  `update_company_settings`, `update_company_playbook`, `invite_member`, `remove_member` and
  `add_policy_document` (research R6), so T030 passes.
  (Done 2026-12-08: the ten tests pass. The nine handlers start with `const refused = await refuseOverLimit(ctx, NAME); if (refused) return refused;` (add_policy_document's handler now wraps `runAddPolicyDocument`, so its direct tests aren't counted). `refuseOverLimit` takes the tool's name for the log line (research R6 updated).)
- [X] T032 [US4] Run the six step 10 write tools' test files, one at a time (FR-022). A test that
  makes more than 20 changes as one person within a minute now meets the limit, as intended: give
  it more people, and record each such change in research.md.
  (Done 2026-12-08: 16 test files that call write tools, in four sequential runs (92, 65, 20 and 98 tests pass), then the cross-tenant suite. No test met the limit. Attempt 8 of the cross-tenant suite took 21.5 s against the 20 s default once it made 105 calls (21 tools, five fields), so it got its own 60-second limit; then all 42 pass. The widget test runs under its own config and calls no server, so it waits for the final run.)

**Checkpoint**: the limit holds under simultaneous calls, in every write tool.

---

## Phase 7: User Story 5 - Forgotten drafts clean themselves up (P3)

**Goal**: the object's one alarm clears a draft 24 hours after its last change, and old change
times one minute after the last change.

**Independent test**: spec.md User Story 5.

- [X] T033 [US5] Extend `test/state/user-state.test.ts` (failing first), with
  `runInDurableObject` to move stored times back and `runDurableObjectAlarm` to run the alarm
  (research R11, R12):
  - after a change, the alarm is set to the earlier of the newest change time plus 60 seconds and
    the draft's last change plus 24 hours;
  - a draft last changed 25 hours ago is gone after the alarm; one changed 23 hours ago stays, and
    the alarm is set for its 24 hours (SC-005);
  - viewing doesn't move the alarm;
  - the alarm deletes change times older than 60 seconds; with nothing left, the object stores
    nothing and has no alarm;
  - a draft that is due while a send began less than 60 seconds ago waits for that send.
  (Done 2026-12-08: six tests, failing first (no alarm was ever set), with `runInDurableObject` moving the stored times back and `runDurableObjectAlarm` running the alarm.)
- [X] T034 [US5] Add `scheduleWake()` and `alarm()` to `src/state/user-state.ts`, and end every
  method that changes storage with `scheduleWake()`, so T033 passes. Then run every
  `test/state/` file and `test/draft-tools.test.ts`, one at a time.
  (Done 2026-12-08: the object's 30 tests pass, then `test/state/draft.test.ts`, `test/state/limit.test.ts`, `test/draft-tools.test.ts` and `test/write-limit-tools.test.ts` in one sequential run (66 pass). `scheduleWake()` calls `setAlarm` and `deleteAlarm` without await, as the storage writes: alarm operations follow the same rules as other storage operations (Cloudflare's Alarms API page), so they join the same implicit transaction and the answer waits for them. A mark left with no draft is deleted by the alarm too (contracts/user-state.md).)

**Checkpoint**: every automated target in FR-023 passes.

---

## Phase 8: User Story 6 - Live in Claude and ChatGPT (P4)

**Goal**: the step runs live, both clients are checked, and the dashboard location is recorded.

**Independent test**: spec.md User Story 6.

- [X] T035 [US6] Ask the learner one question for the live setup (research R14), in plain words:
  how to make room for one Neon branch (suggested: the unused `step-07-dev`) and two Hyperdrive
  configurations (remove step 06's, or move to the Workers Paid plan), listing everything the
  setup will create. Nothing below starts without that answer and one yes.
  (Done 2026-12-09: the learner declined the question and left the choice to Claude, within the requirements (PHR 133). Chosen: a second free Cloudflare account for step 11, so every earlier server keeps running and nothing is paid (research R14, Changed while building).)
- [X] T036 [US6] Count the D1 databases, Neon branches and Hyperdrive configurations again (names and
  counts only), then make room as the learner chose. A branch is deleted by the learner in the Neon
  Console, or by Claude only if the learner asks, after checking that no configuration uses it.
  (In progress 2026-12-09: Neon was at 10 of 10, so Claude deleted step-08-dev, a development branch with no children that no configuration used; step-07-dev has a child. Cloudflare: a second free account for step 11, which the dashboard allows from 2026-12-10, 07:30 UTC, the sign-in's seventh day.)
  (Done 2026-12-09: Cloudflare: the learner signed up a new Cloudflare account with a second email the same day, instead of waiting for a second account under the first sign-in (allowed from 2026-12-10), so step 11 runs on that account's Free plan, with no wait and nothing paid (Changed while building). It started with no D1 database, Hyperdrive configuration or Worker, and had no workers.dev subdomain: Claude registered yaseen-fde2 through the API, since the dashboard's automatic name would hold part of the email. Wrangler was signed out of the first account and into the new one (the first account's servers keep running). Neon: 10 of 10 branches, after step-08-dev was deleted for step-11, as above.)
- [X] T037 [US6] Create the Neon branch `step-11` from `step-10` with neonctl (`--no-secrets`), write
  `.env.live` without printing it, and run `db:migrate:all:live`, which should find nothing to apply.
  (Done 2026-12-09: `step-11` created from `step-10` with `--no-secrets` (the output held no password or connection string). `.env.live` written straight from neonctl, never printed, in step 10's shape (neondb and tenant_saffron, as `neondb_owner`). `db:migrate:all:live`: 0 applied, 15 already applied, on both databases.)
- [X] T038 [US6] Create the D1 database `learn-mcp-step-11-auth` (with its sign-in migrations,
  remote), the KV namespace and the two Hyperdrive configurations (`db:connector:live`), and put
  their IDs in `wrangler.jsonc`.
  (Done 2026-12-09, on the second account: D1 learn-mcp-step-11-auth (APAC) with both sign-in migrations applied remotely; KV learn-mcp-step-11-cache; `npm run db:connector:live` gave stockroom_app a new password on the step-11 branch and created learn-mcp-step-11 and learn-mcp-step-11-saffron, caching disabled. The script treats only the all-zero ID as a placeholder, so HYPERDRIVE_SAFFRON's placeholder (ending in 1) was set to all zeros for the run; then both real IDs went into wrangler.jsonc. BETTER_AUTH_URL is now https://learn-mcp-step-11.yaseen-fde2.workers.dev (also the example in src/auth/auth.ts).)
- [X] T039 [US6] Set `BETTER_AUTH_SECRET` with `wrangler secret put` (a new value, never printed),
  then `npm run deploy`. The first deploy creates the `UserState` namespace from migration `v1`.
  (Done 2026-12-09: BETTER_AUTH_SECRET set from 32 random bytes piped into `wrangler secret put`, never printed (it created the Worker). Deployed with `npx wrangler deploy` rather than `npm run deploy`, because free memory was under 500 MB and the widget and skill builds were from that morning with unchanged sources: version fad4b208-99cf-4f86-bb7d-2df42ce34a96, 5,584.83 KiB (1,151.91 KiB gzipped), startup 181 ms, USER_STATE bound to UserState (migration v1). Without a token, /mcp answers 401 with WWW-Authenticate, and the protected-resource metadata 200.)
- [X] T040 [US6] Sign up the made-up people (passwords only through serve-once), then run
  `db:seed:live`, `db:tenant:saffron:live` and `embed:live`, as in step 10.
  (Done 2026-12-09: four made-up people signed up through the live sign-in pages by script (the passwords made up inside the script, kept in a scratchpad accounts file, never printed): the shared company's admin (her sign-up made the company) and Saffron's admin; `db:tenant:saffron:live -- --admin-email` made saffron-retail in the new D1 with her as admin (the tenants row and Saffron's 202 orders were already on the branch, copied from step-10); then each admin invited a member with invite_member, and each member signed up on the link's page and accepted. `db:seed:live` copied the demo sales into the shared company (200 orders, 400 lines, 27 products, 32 customers); `embed:live` loaded its three policy documents (6 passages each) and embedded its 27 product descriptions with bge-m3. Saffron's policies and embeddings were already on the branch from step 10, so they weren't loaded again.)
- [X] T041 [US6] Check the live `/mcp` by script, as a made-up member of each company: a draft over
  three calls, `view_draft`, `submit_draft`, `list_orders`, then 25 quick writes with the refusals'
  waits, with `wrangler tail` running as proof.
  (Done 2026-12-09, as each company's member (shared tier in PKR, Saffron in AED), with live-check-11.mjs: the draft built over three calls (customer 1, 5 of P-01, then 3 of P-02 with P-01 changed to 8), view_draft with both lines and the estimate, submit_draft saved it (orders 1201 and 1203), the draft empty afterwards and list_orders' newest order that one with two lines; after a quiet minute, 25 quick changes: 20 accepted and 5 refused with "Too many changes ... Try again in N seconds" (waits 12 to 9 s and 14 to 12 s), view_draft unchanged by the refusals, one change accepted after the wait, the draft cleared a minute later. All checks passed for both. Proof: `wrangler tail --format json` logged 72 tools/call requests, all HTTP 200 (58 add_to_draft, 6 view_draft, 4 clear_draft, 2 submit_draft, 2 list_orders), 2 token refreshes, 2 server/discover, and 129 UserState Durable Object events, through KHI.)
- [X] T042 [US6] Connect the live server in claude.ai and ChatGPT and run quickstart section 5's
  prompts as a made-up member. Save `claude.png` and `chatgpt.png`, cropped of anything private,
  showing a draft built over several messages and sent, and the limit's refusal. Find the
  `UserState` objects in the Cloudflare dashboard and record where, with the date (SC-009).
  (Done 2026-12-09. ChatGPT as Saffron's member: draft over three messages, sent as #1204, listed; prompt 7's 40 changes all went through, since ChatGPT calls one tool at a time, about 4 s each, under 20 a minute; so a scratchpad script (fill-limit-11.mjs) used up the same person's 20 changes at once, and the next change asked in ChatGPT was refused with a 45-second wait, then accepted after it. claude.ai as the shared company's member: the same draft, sent as #1202, listed; after a quiet minute the script used up the 20 changes, and "Set P-01 to 9" was refused ("Try again in 45 seconds"); Claude waited and the change went through. Both screenshots are crops of the chat joined into one image, with no sidebar or account. The UserState objects: the dashboard refused every page in the browser Claude used, so the evidence is Cloudflare's API: namespace learn-mcp-step-11_UserState with 4 objects holding stored data, on 2026-12-09.)

---

## Phase 9: Polish & Cross-Cutting

- [X] T043 [P] Create `.github/workflows/step-11-durable-objects.yml` from step 10's workflow, for the
  step folder and port 54335 (FR-024).
  (Done 2026-12-08: `.github/workflows/step-11-durable-objects.yml`, copied from step 10's workflow for the step folder (the tests default to port 54335 in `test/global-setup.ts` and `vitest.config.ts`). It parses, with seven steps.)
- [X] T044 Write `NOTES.md` (FR-026), starting with the live `/mcp` URL, then:
  - what each store is: its name, storage, consistency and alarm;
  - why the handler stays stateless, and how that differs from one `McpAgent` object per session;
  - what happens to an object with no requests, and when an object is the wrong choice;
  - the limit compared with Cloudflare's rate-limiting binding, from its docs, with the date;
  - where the objects appear in the dashboard, with the date;
  - the live checks and prompts, and the known limits (plan.md);
  - the submission checklist, then the learner's Reflection last.
  (Done 2026-12-09: NOTES.md starts with the live URL; Going live has the second account, the resources, the deploy, the scripted check, ChatGPT, claude.ai and the UserState objects from the API, since the dashboard refused every page in the browser Claude used. The connector-password fix is under Mistakes. The Reflection is left for the learner.)
- [X] T045 Round 1 of the end-of-step review: a second Claude agent, read-only. Fix its findings,
  test first.
  (Done 2026-12-09: a second Claude agent, review only. No cross-tenant leak, nothing high. Fixed test first: the commit deadline got a test (failing in both tiers with the check removed); abortSend deletes a draft that expired during a failed send, and submit_draft says so; an answer no longer claims a change that did not happen (a code not in the draft counted as one). New tests for failures in each draft tool, simultaneous changes, the 24 hours restarting, and cross-tenant attempt 19 (the limit). Before the fixes: 65 Workers files (1,002 tests), 11 Node files (121) and the type check passed; after them, the changed files passed (draft-tools 40, user-state 32, cross-tenant 44, write-limit-tools 10).)
- [X] T046 Round 2: Codex CLI, review only, on a copy without secrets, with the learner's yes. Fix
  its findings, test first.
  (Done 2026-12-09, with the learner's yes: Codex 0.162.1 read a 32-file bundle of the secret-free copy from an empty folder, with every tool turned off, and called none. One finding, medium: a draft past its 24 hours could still be viewed, changed or sent if its alarm ran late. Fixed test first: every call now treats it as no draft, and the alarm is still set for it. user-state 35 and draft-tools 42 pass; tsc passes.)
- [X] T047 Run the type check and every test file one last time, one at a time. If code changed after
  T039, redeploy with the learner's yes.
  (Done 2026-12-09, after round 2: `npm run typecheck` passed; 65 Workers test files (1,020 tests) and 11 Node test files (121 tests) passed, run one file after another in groups of five to ten. An earlier attempt the same day lost the session twice with little memory free, and one group of ten ran past its time limit when workerd crashed under memory pressure; its files passed when run again in groups of five. The deploy (T039) hasn't happened yet, so it will ship this code; run again only if code changes after it.)
- [X] T048 Add "Changed while building" notes to every design file that changed, mark every task,
  and scan the files to commit for secrets, NUL bytes and invisible characters.
  (In progress 2026-12-09: the hand-off scan of the 253 paths git would commit found no secret, private detail, empty file or zero byte, and no file holds a value from the git-ignored secret files or the Wrangler login. The only invisible characters are three intentional ones inherited unchanged from steps 8 to 10. To run again before the hand-off.)
  (Done 2026-12-09, after the live setup: plan.md's Changed while building has the second sign-in, the connector password and the limit in ChatGPT; every task to T047 and T042 is marked; the scan of 264 files found no secret, email, account ID or NUL byte, only the seven intentional findings carried over from earlier steps (the byte-order mark in split.ts and its test, made-up connection strings in tests and the local test config). The connector fix touches only the live setup script, not the Worker, so no redeploy was needed.)
- [X] T049 Write the Reflection from the learner's own choices. Offer options only, because the
  Reflection is theirs. Step 11 isn't a milestone, so there is no defence video.
  - Done 2026-12-10: three options for each line, from this step's NOTES. The learner chose 1a, 2c and 3c, and Claude wrote them out in NOTES.md, as in step 10.
- [X] T050 Hand off: summarize the step, and ask, in plain words, whether to commit, tag
  `step-11-done` and push to the fork. An approval covers only this step.
  - Done 2026-12-10: the learner said yes to one commit each for steps 11, 12 and 13, each tagged, then a push to the fork's origin. Committed as ea873a9 (257 files: the step folder, its specs, its prompt records and its CI workflow), tagged `step-11-done` and pushed; PHRs 109 and 110 kept out.

---

## Dependencies

- **Setup (T001 to T005)** comes first; T005 must pass before anything new is added (FR-002).
- **Foundational (T006 to T009)** blocks every story.
- **US1 (T010 to T017)** comes before US2, which sends the draft US1 builds.
- **US2 (T018 to T021)** comes before US3, whose suite covers all four tools.
- **US3 (T022 to T025)** completes the MVP.
- **US4 (T026 to T032)** needs the four tools, to add the limit to all nine write tools.
- **US5 (T033 to T034)** needs every storage-changing method, to end each with `scheduleWake()`.
- **US6 (T035 to T042)** needs the code finished, and the learner's answer and yes.
- **Polish (T043 to T050)**: T043 can start any time; T044 needs US6; the reviews follow NOTES.

## Parallel Examples

- T010 (`test/state/draft.test.ts`) and T014 (`test/draft-tools.test.ts`) can be written together,
  but they run one at a time.
- T026 (`test/state/limit.test.ts`) can be written while US3 is being fixed.
- T043 (the CI workflow) touches no step file.

## Implementation Strategy

1. **MVP**: Setup, Foundational and US1 to US3. A draft is built, shown, sent as one order, and kept
   to its person and company, with the cross-tenant suite passing.
2. Then the limit in every write tool (US4) and the alarm (US5).
3. Then the live setup, both clients, NOTES.md and the reviews.

## Requirement Coverage

| Requirement | Tasks |
| --- | --- |
| FR-001 to FR-003 | T002 to T005, T048 |
| FR-004 | T008, T009, T022 to T024 |
| FR-005 | T009, T044 (no state in the handler; the objects aren't tied to sessions) |
| FR-006 | T013, T019, T033 |
| FR-007 to FR-009 | T010 to T017 |
| FR-010 to FR-012 | T018 to T021 |
| FR-013, FR-014 | T014, T023 |
| FR-015 to FR-019 | T026 to T032 |
| FR-020, FR-021 | T033, T034 |
| FR-022 | T005, T032, T047 |
| FR-023 | T008 to T034 |
| FR-024 | T043 |
| FR-025 | T035 to T042 |
| FR-026 | T044, T049 |
| FR-027 | T042 |
