# Tasks: Step 21, Capstone: Stockroom Inventory

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

`(L)` marks what only the learner can do.

## Phase 1: US1, a new product on its own resources

- [x] T001 Copy step 20's source and config into `step-21-capstone-mcp-app/` (no README, NOTES, screenshots,
  node_modules, .cloudflare, dist, .env files, live-accounts files or .dev.vars).
- [x] T002 Rename to `learn-mcp-step-21`, compatibility date 2026-12-17, every ID `NOT_CREATED`; packages,
  typecheck; commit the plain copy.
- [x] T003 The new architecture rules and their check, in a commit of their own.
- [x] T004 Take out the sales code, its tables, tools, screens, scripts, tests and documents.

## Phase 2: US2, a company with staff and managers

- [x] T005 Roles `staff` and `manager` in Better Auth, the guard, the pages and the invitations; the three scopes.
- [x] T006 Migrations 0001 (the connector role) and 0002 (settings); `get_company`, `update_company_settings`.
- [x] T007 Members: list, invite, remove; confirmations spent in Neon; tests.

## Phase 3: US3 and US4, stock and suppliers

- [x] T008 Migrations 0003 (the catalog and the suppliers), 0004 (orders, their lines and events) and 0005 (the
  movements, and the views that add everything up).
- [x] T009 `stock.ts`, `movements.ts`; `show_stock`, `get_product`, `list_stock_movements`,
  `record_stock_movements`, `record_stock_count`; tests, with two people selling the last one.
- [x] T010 `add_product`, `update_product`, `list_suppliers`, `get_supplier`, `add_supplier`, `update_supplier`,
  `set_supplier_prices`; tests.
- [x] T011 Two sample companies, and the command that refreshes them.

## Phase 4: US5, purchase orders

- [x] T012 `src/inventory/orders.ts`: the one writer of orders, with every move checked against the last event.
- [x] T013 `create_purchase_order` with the approval rule, `list_purchase_orders`, `show_purchase_order`; tests.
- [x] T014 `approve_purchase_order`, `cancel_purchase_order`, `mark_order_sent` with the WhatsApp link; tests.
- [x] T015 `receive_delivery`: in parts, twice, too much; tests.
- [x] T016 The cross-tenant suite: every tool with a code or a number, every table, the sealed confirmations.

## Phase 5: US6, the right screen

- [x] T017 The stock table and the reorder form.
- [x] T018 The purchase-order card, with its buttons.
- [x] T019 The dashboard's parts and its screen.

## Phase 6: US7 and US8, the extras

- [x] T020 Extra 1: the skill, the playbook, `update_company_playbook`; tests.
- [x] T021 Extra 2: the parser, the queue, `import_from_csv`, `get_import_status`; tests, with a demotion in the
  middle.

## Phase 7: US9 and US10, safe, proven and released

- [x] T022 `SECURITY.md`: the threat model, a test for each risk, the injection test on notes.
- [x] T023 Logs, traces, `OBSERVABILITY.md`.
- [x] T024 The workflow: test, build, staging, checks, approval, production. Committed on its own.
- [x] T025 Neon project, D1 databases, queues for both environments.
- [x] T026 (L) The two commands that hold a secret, for staging and for production.
- [x] T027 Staging, its checks, production, its checks; a rollback tried.
- [ ] T028 (L) The Cloudflare token and the GitHub environments; then one release through the workflow.
- [ ] T029 The 25 prompts in claude.ai, ChatGPT and Claude Desktop; `claude.png`, `chatgpt.png`.
- [x] T036 What the claude.ai pass showed, in 0.10.0: the skill `everyday-stock-work`, both names in the WhatsApp
  message, and no opening stock that the person didn't give; tests.
- [x] T037 What the ChatGPT pass showed, in 0.10.2: a confirmation of 36 characters for the second call, and words that
  say whose yes is needed; tests.

## Phase 8: US11 and US12, a price, a client, and right by the client's measure

- [ ] T030 (L) The interview, with the sheet Claude made.
- [ ] T031 `CLIENT.md`: the notes, the proposal, the price with its costs.
- [ ] T032 (L) The live demo, the client's words on it and the five acceptance tests.
- [x] T038 The rows for the oracle, in days ago; the match rule; the comparison; tests; the gate in `RELEASE.md`.
- [ ] T039 The cases, from the client's five acceptance tests (after T030).
- [ ] T040 (L) Each answer, worked out from the rows.
- [ ] T041 The comparison on staging, and the mismatches to the learner before any change.
- [ ] T042 (L signs in) The browser on staging as the made-up people, with pictures and console errors.
- [ ] T043 `VERIFICATION.md` for the commit that is tagged.
- [ ] T033 `NOTES.md`: architecture, decisions, extras, setup for a new client, limits, demo script, evaluation,
  price, required reading, Reflection.
- [ ] T034 (L) The demo video, defence 6, the reading and the Reflection's words.
- [ ] T035 Scans, a fresh clone tested, commit, tag `step-21-done`, push, the form.
