# Tasks: Step 09 Generative UI with MCP Apps

**Input**: Design documents from `specs/step-09-generative-ui-mcp-apps/` (plan.md, spec.md,
research.md, data-model.md, contracts/, quickstart.md)
**Tests**: yes. The constitution (V, tests outrank grades) and step 08's practice: each behaviour gets
a failing test first. Server tests run in the Workers runtime, one file at a time (never two Vitest
runs at once); screen tests run in Node with `vitest.widgets.config.ts`.
**Paths**: relative to `step-09-generative-ui-mcp-apps/` unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story from spec.md (US1 to US8)

---

## Phase 1: Setup

- [X] T001 Check read-only that the fork has the bootcamp's latest main and that step 08 is
  committed and tagged (`git status`, `git log`, the `step-08-done` tag on the fork).
- [X] T002 Copy step 08 into `step-09-generative-ui-mcp-apps/` following AGENTS.md "Copying a step":
  source and config only (not README.md, NOTES.md, the screenshots, `node_modules/`, `.wrangler/`,
  `.dev.vars`, `.env*`); rename every `step-08` to `step-09` (Worker name, `package.json`, the
  server's name, `BETTER_AUTH_URL`, the KV and Hyperdrive names, the test cluster folder
  `learn-mcp-step-09-pg`); set `compatibility_date` to today in UTC; set the test port default to
  54333 in `test/global-setup.ts` and `vitest.config.ts`; leave the resource IDs in `wrangler.jsonc`
  as placeholders until T039.
- [X] T003 Run `npm install`, then add, pinned: `@modelcontextprotocol/ext-apps@2.0.4`,
  `react@19.3.1`, `react-dom@19.3.1`, and as dev dependencies `vite@8.4.1`,
  `vite-plugin-singlefile@2.3.4`, `@types/react@19.3.3`, `@types/react-dom@19.3.0` in `package.json`.
- [X] T004 Write the git-ignored `.env.test` (`PG_BIN` as step 08, `TEST_PG_PORT=54333`) and a new
  `BETTER_AUTH_SECRET` in `.dev.vars`, without printing it; check both are ignored by git.
- [X] T005 Run `npm run typecheck`, then every test file one at a time (`find test -name "*.test.ts"`):
  all of step 08's tests must pass before anything new is added (FR-002).

---

## Phase 2: Foundational (blocks every story)

- [X] T006 Check the installed `@modelcontextprotocol/ext-apps` 2.0.4 types: `registerAppTool`,
  `registerAppResource`, `RESOURCE_MIME_TYPE`, `useApp` (does it connect by itself), `useHostStyles`,
  `callServerTool`, `updateModelContext`, `sendMessage` and the host-capability field for
  `updateModelContext`; note any difference from research R1 and R9 under "Changed while building"
  in `specs/step-09-generative-ui-mcp-apps/research.md`.
- [X] T007 Write `test/order-rules.test.ts` first (the module has no import, its values match step
  08's), then move the order limits into `src/shared/order-rules.ts` (no imports) and import or
  re-export them from `src/sales/orders.ts`, `src/sales/periods.ts` and `src/tools/create-order.ts`
  with the same values and messages (research R4); run the new test and
  `test/create-order.test.ts`.
- [X] T008 [P] Create `widgets/tsconfig.json` (DOM, `jsx: react-jsx`, strict), `widgets/vite.config.ts`
  (one single-file build per screen, chosen by the build script), `widgets/shared/styles.css`
  (host variables with `light-dark()` fallbacks and `color-scheme`), `widgets/shared/format.ts`,
  `widgets/shared/status.tsx` (one `aria-live` status), `widgets/shared/call-tool.ts` (calls a tool,
  returns its structured content or its error text) and `widgets/shared/use-screen.ts` (`useApp`,
  `useHostStyles`, the latest tool input and result).
- [X] T009 [P] Create a first, minimal version of each screen that renders "Loading…" and then its
  tool result's text: `widgets/orders-table/`, `widgets/sales-chart/`, `widgets/order-form/`
  (`index.html` and `main.tsx` each), so the build has three inputs.
- [X] T010 Write `test/widgets/budget.test.ts` first, then `scripts/build-widgets.ts`: build each
  screen with Vite's API into `widgets/dist/`, fail over 500 KB naming the screen and size, and write
  `src/widgets/bundles.generated.ts` (`SCREENS` with `uri`, `html`, `bytes`, `hash`; data-model.md).
  Add `widgets/dist/` and `src/widgets/bundles.generated.ts` to a new `.gitignore` in the step folder.
- [X] T011 Add the npm scripts in `package.json`: `build:widgets`; `dev`, `test`, `typecheck` and
  `deploy` run it first; `test` runs `vitest run`, then `vitest run --config
  vitest.widgets.config.ts`; `typecheck` also runs `tsc -p widgets`. Create `vitest.widgets.config.ts`
  (Node, `test/widgets/**`, the automatic JSX runtime) and exclude `test/widgets/**` from
  `vitest.config.ts`.
- [X] T012 Write `test/widget-resources.test.ts` first (resources/list has the three `ui://` resources
  with `text/html;profile=mcp-app`; resources/read returns each screen's HTML from `SCREENS`; the HTML
  is the same for a member of the shared-tier company and of Saffron, and holds neither company's ID
  or name), then `src/widgets/resources.ts` with `registerAppResource`, called from `src/server.ts`.

**Checkpoint**: `npm run build:widgets` prints three sizes under 500 KB; the type check and the new
tests pass.

---

## Phase 3: User Story 1 - Orders appear as a table (P1) 🎯 MVP

**Goal**: `list_orders` shows the orders table; the table loads more pages through the host.
**Independent test**: spec.md User Story 1.

- [X] T013 [P] [US1] Write `test/widgets/paging.test.ts` first: joining pages keeps newest first,
  refuses a page that repeats an order number, keeps the filters and `has_more`, builds the next
  call's arguments (the opening filters, the page size, `cursor`).
- [X] T014 [P] [US1] Write `test/widgets/orders-table.test.tsx` first, rendering to static HTML: a
  caption with the filters used, `th` with `scope="col"`, one row per order with the total in the
  currency, "large" in words, the empty state, a customer name with markup shown as text, and the
  "Show more orders" button only when `has_more`.
- [X] T015 [US1] Implement `widgets/orders-table/paging.ts` and `widgets/orders-table/OrdersTable.tsx`
  and wire them in `widgets/orders-table/main.tsx`: draw from the result, call `list_orders` with the
  next cursor through `call-tool.ts`, keep the rows on a refusal and show its text.
- [X] T016 [US1] In `test/list-orders.test.ts`, assert first that `tools/list` gives `list_orders`
  `_meta.ui.resourceUri` = `SCREENS["orders-table"].uri` and a description starting "Shows the orders
  in a table"; then link it in `src/tools/list-orders.ts` (`registerAppTool` or `_meta`, per T006)
  and update the description; its text and output stay as in step 08.
- [X] T017 [US1] Rebuild, then run `test/widgets/` and `test/list-orders.test.ts`,
  `test/widget-resources.test.ts` one at a time: green.

---

## Phase 4: User Story 3 - Sales appear as a chart (P2)

**Goal**: `get_sales_summary` shows a bar chart that can switch grouping.
**Independent test**: spec.md User Story 3.

- [X] T018 [P] [US3] Write `test/widgets/bars.test.ts` first: bar lengths scale to the biggest
  revenue, months stay in calendar order, products and customers biggest first, zero revenue gives
  no bar, long labels are shortened with the full label kept, and the next call's arguments keep the
  period's months.
- [X] T019 [P] [US3] Write `test/widgets/sales-chart.test.tsx` first: the SVG has `role="img"` and an
  `aria-label` naming the biggest group and the total; the same numbers appear in a table; "N more
  groups not shown"; the empty state; a radio group for month, product and customer with labels.
- [X] T020 [US3] Implement `widgets/sales-chart/bars.ts` and `widgets/sales-chart/SalesChart.tsx`
  and wire them in `widgets/sales-chart/main.tsx`, calling `get_sales_summary` for another grouping.
- [X] T021 [US3] In `test/sales-summary.test.ts`, assert first the `_meta.ui.resourceUri` and a
  description starting "Shows a bar chart"; then link and describe the tool in
  `src/tools/get-sales-summary.ts`; its text and output stay as in step 08.

---

## Phase 5: User Story 4 - Record an order from a form (P2)

**Goal**: `open_order_form` shows the form; the form records an order through `create_order`.
**Independent test**: spec.md User Story 4.

- [X] T022 [P] [US4] Write `test/open-order-form.test.ts` first (contracts/mcp-tools.md): the output
  shape; customers and products by name, at most 100 each, with the counts left out; no email; the
  currency and today's date; the text lists both and says how to order in words; annotations
  read-only and idempotent; a member and an admin may call it; any argument is refused;
  `_meta.ui.resourceUri` = `SCREENS["order-form"].uri`.
- [X] T023 [P] [US4] Write `test/widgets/form-state.test.ts` first: each rule from
  `src/shared/order-rules.ts` gives its field error (no customer, no lines, 21 lines, a quantity of 0
  or 1,001, a product twice, a date after today); the states go `idle` → `sending` → `saved` or
  `refused`; `saved` is final; a send while `sending` makes no second call; the `create_order`
  arguments leave out `order_date` when it is today.
- [X] T024 [P] [US4] Write `test/widgets/order-form.test.tsx` first: a label for every field, the
  lines in a `fieldset` with a `legend`, errors tied to their fields with `aria-describedby`, the
  status region, the button disabled and saying "Recording…" while sending, and the saved order's
  number, lines and total.
- [X] T025 [US4] Implement `src/sales/order-form-data.ts` (the fixed queries of data-model.md, each
  with `org_id = $1`) and `src/tools/open-order-form.ts`, registered in `src/server.ts`.
- [X] T026 [US4] Implement `widgets/order-form/form-state.ts` and `widgets/order-form/OrderForm.tsx`
  and wire them in `widgets/order-form/main.tsx`: one `create_order` call per send; on success
  `updateModelContext` when the host supports it, else `sendMessage` (research R9).
- [X] T027 [US4] Add to `create_order`'s description, test first in `test/create-order.test.ts`: "If
  the person wants to pick from a list, call `open_order_form` instead." in
  `src/tools/create-order.ts`.

---

## Phase 6: User Story 2 - Every screen stays inside its company (P1)

**Goal**: no screen and no screen call crosses companies, in either tier.
**Independent test**: spec.md User Story 2. (After US1, US3 and US4, because it covers their calls.)

- [X] T028 [US2] Extend `test/tenancy/cross-tenant.test.ts` first: `open_order_form` in both
  directions and both tiers returns only the caller's customers and products; `list_orders` with a
  cursor from another company is refused; `create_order` with the arguments a screen sends records
  the order in the caller's company only; a removed member's `open_order_form` call is refused.
- [X] T029 [US2] Make T028 pass without weakening any check; run `test/tenancy/cross-tenant.test.ts`,
  `test/widget-resources.test.ts` and `test/open-order-form.test.ts` one at a time.

---

## Phase 7: User Story 5 - The model picks the right screen (P2)

- [X] T030 [US5] Review the three linked tools' descriptions and `create_order`'s against research
  R7, and extend `test/contract.test.ts` with `open_order_form`'s annotations and the three links.
- [X] T031 [US5] Add the twelve prompts of quickstart.md section 5 to `NOTES.md`, with a column for
  each client's result (filled in T052).

---

## Phase 8: User Story 6 - A text answer behind every screen (P3)

- [X] T032 [US6] Confirm with step 08's tests, unchanged, that `list_orders` and `get_sales_summary`
  answer as before, and with T022 that `open_order_form`'s text lists every customer and product it
  returns; add a test in `test/widget-resources.test.ts` that a client declaring no UI support still
  gets the same text and structured results.

---

## Phase 9: User Story 7 - Screens fit the chat (P3)

- [X] T033 [P] [US7] Write `test/widgets/contrast.test.ts` first: every text and background pair in
  `widgets/shared/styles.css` reaches 4.5 to 1 in light and in dark; then adjust the colours.
- [X] T034 [P] [US7] Check every screen at 320 and 760 pixels wide and with the keyboard only, in a
  local preview of the built files, and fix what fails in `widgets/shared/styles.css` and the
  screens.
- [X] T035 [US7] Record each screen's size from `npm run build:widgets` in `NOTES.md`.

---

## Phase 10: User Story 8 - Live in Claude and ChatGPT (P4)

- [X] T036 [US8] Ask the learner one question for the live setup (research R12), listing what will
  be created, then wait for the yes.
- [X] T037 [US8] Count the Neon branches; if `step-09` and `step-09-dev` don't fit in the free plan's
  10, ask the learner to delete an old development branch, then create both with neonctl and write
  their owner connection strings to the git-ignored `.env.live` and `.env` without printing them;
  confirm `tenant_saffron` exists on both.
- [X] T038 (Skipped: the learner chose the step-09 branch only, so there is no step-09-dev; the screens were checked in a stand-in host instead.) [US8] Run `npm run db:connector` for `step-09-dev`, then `npm run dev` and check the three
  links and resources with the MCP Inspector (quickstart section 3).
- [X] T039 [US8] Create the D1 database `learn-mcp-step-09-auth` (and apply the sign-in migrations
  remotely), the KV namespace and the two Hyperdrive configurations (caching off), and write their IDs
  in `wrangler.jsonc`.
- [X] T040 [US8] Set `BETTER_AUTH_SECRET` with `wrangler secret put` (a new value, never printed), run
  `npm run deploy`, and record the version, size and start-up time.
- [X] T041 [US8] Sign up the made-up people (passwords only through serve-once), create the
  companies, then `db:seed:live`, `db:tenant:saffron:live` and `embed:live`, as in step 08.
- [X] T042 [US8] Check the live `/mcp` by script as a made-up member: `tools/list` shows the links,
  `resources/read` returns the screens, and `open_order_form` answers for both companies.
- [X] T043 [US8] Connect the live server in claude.ai (and Claude Desktop if available) and ChatGPT
  as made-up members; run the twelve prompts and the interactions of quickstart section 5; save
  `claude.png` and `chatgpt.png` cropped to the chat; record results and differences in `NOTES.md`.
  (Done 2026-12-08 in claude.ai and ChatGPT; Claude Desktop was not tried. The test browser signed
  in through a local forwarder outside the repo.)

---

## Phase 11: Polish & Cross-Cutting

- [X] T044 [P] Create `.github/workflows/step-09-widgets.yml` from step 08's workflow, for the step 09
  folder (contracts/screens-and-ci.md).
- [X] T045 Write `NOTES.md`: the live `/mcp` URL first; how to run and test; the screens and their
  sizes; where this step sits among fixed, approved-parts and open screens (book lesson 20.10); the
  twelve prompts with results; the differences between clients; the known limits; the checklist's
  status; and a place for the learner's Reflection.
- [X] T046 Round 1 of the end-of-step review (a second Claude agent, read-only); fix findings tests
  first.
  (Done 2026-12-08: two medium and four low findings; all fixed but one, which is a known limit in
  `NOTES.md`, "Review rounds".)
- [X] T047 Round 2: Codex CLI, review only, with the learner's yes; fix findings tests first.
  (Done 2026-12-08 on a copy without secrets: no confirmed findings; caveats in `NOTES.md`.)
- [X] T048 Run the suite and the type check one last time; if code changed after T040, redeploy with
  the learner's yes and re-check one live call.
  (Done 2026-12-08: suite and type check passed after the round 1 fixes; redeployed with the
  learner's yes as version d8fa46e9, and the live check matched the screens to this build.)
- [X] T049 Add "Changed while building" notes to every contract in
  `specs/step-09-generative-ui-mcp-apps/contracts/` that changed, and mark every task here `[X]`.
  (Done 2026-12-08: notes for round 1 in both contracts and in `data-model.md`; round 2 changed
  nothing.)
- [X] T050 Write the Reflection from the learner's choices into `NOTES.md`.
- [X] T051 Hand off: check the fork is synced, list the files to commit with no secrets or zero bytes
  among them, and ask the learner who commits, tags `step-09-done` and pushes.
  (Done 2026-12-08: synced, scan clean; the learner asked Claude to commit, tag and push to the fork.)
- [X] T052 Fill in the twelve prompts' results in `NOTES.md` from T043 (kept separate so T031's table
  can be written before the live checks).

## Dependencies

- Setup (T001 to T005) → Foundational (T006 to T012) → US1 (T013 to T017) → US3 (T018 to T021) and
  US4 (T022 to T027), which can go in either order → US2 (T028, T029), which covers all three
  screens' calls → US5, US6 and US7 → US8 (live) → Polish.
- T039 writes the IDs that T040 deploys; T041 needs the deploy; T043 needs T041.

## Parallel Examples

- T008 and T009 (different folders); T013 and T014; T018 and T019; T022, T023 and T024; T033 and
  T034; T044 beside any phase. Test runs themselves never run in parallel.

## Implementation Strategy

1. MVP: Setup, Foundational and US1: the orders table works in a local preview and its tests pass.
2. Then the chart and the form, then the cross-tenant suite over all three.
3. Then the descriptions, the text behind the screens and the fit checks.
4. Then the live setup and the checks in both clients, and the reviews.

## Requirement Coverage

| Requirement | Tasks |
| --- | --- |
| FR-001 to FR-003 | T002 to T005, T039 to T041, T051 |
| FR-004, FR-009, FR-018, FR-020 | T008 to T012, T035 |
| FR-005, FR-007 | T015, T016, T020, T021, T025, T026 |
| FR-006 | T022, T025 |
| FR-008 | T028, T029 |
| FR-010 | T023, T024, T026 |
| FR-011 | T018 to T020 |
| FR-012, FR-013 | T013 to T015 |
| FR-014 | T016, T021, T027, T030, T031, T052 |
| FR-015 | T032 |
| FR-016, FR-017, FR-019 | T008, T024, T033, T034 |
| FR-021 | T006, T008 |
| FR-022 | T044 |
| FR-023, FR-025 | T036 to T043 |
| FR-024 | T045, T050, T052 |
