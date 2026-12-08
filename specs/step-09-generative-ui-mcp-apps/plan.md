# Implementation Plan: Step 09 Generative UI with MCP Apps

**Branch**: `main` (no feature branch) | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-09-generative-ui-mcp-apps/spec.md`

## Summary

Step 09 copies step 08's multi-tenant server and gives three of its answers a screen, with the MCP
Apps standard. Three React screens (an orders table, a sales chart and an order form) are built with
Vite into one self-contained HTML file each, embedded in the Worker at build time, and served as
`ui://` resources with the MCP Apps MIME type. `list_orders` and `get_sales_summary` point to the
table and the chart; a new read-only tool, `open_order_form`, returns the company's customers and
products and points to the form, which records the order by calling `create_order` through the host.
Screens get data only from tool results and tool calls made over the person's own connection, so
step 07's guard and tenant router check every call. Every tool keeps its text answer for clients
without screens. A build step fails when a screen passes its size budget; the screens' logic and
markup are tested in Node, the server side in the Workers runtime as before.

## Technical Context

**Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts, TSX for the screens
**Primary Dependencies**: as step 08 (`agents` `createMcpHandler`, MCP SDK v2 2.4.0, Zod 4, Better
Auth 1.7.29, `pg`, the Workers AI binding), plus `@modelcontextprotocol/ext-apps` 2.0.4 (its peers
are MCP SDK v2), `react` and `react-dom` 19.3.1; for the build only: `vite` 8.4.1 (the copy Vitest
already uses), `vite-plugin-singlefile` 2.3.4, `@types/react` 19.3.3, `@types/react-dom` 19.3.0
**Storage**: as step 08 (Neon with pgvector through Hyperdrive, D1 for sign-in, KV for settings and
tiers); no new table or migration
**Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2 for the server, as in step 08;
a second Vitest config in Node for the screens (pure logic, and markup rendered with
`react-dom/server`)
**Target Platform**: Cloudflare Workers (`learn-mcp-step-09`); claude.ai, Claude Desktop and ChatGPT
**Project Type**: a remote MCP server (one Worker) that also serves three UI resources
**Performance Goals**: SC-005: a screen within two seconds of its tool's answer; each screen file
under 500 KB before compression (research R3)
**Constraints**: about 0.7 GB of free memory here (tests one file at a time); Neon's free plan of 10
branches per project (research R12); no network for the screens (default MCP Apps CSP)
**Scale/Scope**: three screens, one new tool, two companies with about 40 customers and 30 products
each

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's prompts 1 to 7 and its checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the CI workflow in
    `.github/workflows/`.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - The design: screens hold no data and reach the server only through the host, over the person's
    own connection, so every call passes step 07's guard and `withTenant`; `open_order_form` reads
    with the company from the token and an `org_id` filter in each query; no input names a company.
  - The tests: `test/tenancy/cross-tenant.test.ts` (the form's data in both directions and both
    tiers), `test/open-order-form.test.ts`, and `test/widget-resources.test.ts` (the served screens
    are identical for two companies and hold no data).
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ The screens are static and
  public to any signed-in person; no secret or token reaches them or the generated module.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅ claude.ai, Claude Desktop and
  ChatGPT: User Story 8, with the twelve prompts and screenshots (quickstart section 5).
- [x] **G5 Stack and spec comply.** ✅ `createMcpHandler`, SDK v2, Zod 4 strict objects, MCP
  2026-07-28, and only the standard `@modelcontextprotocol/ext-apps` APIs (AGENTS.md: React widgets
  from step 9). No `McpAgent`, no `window.openai`, no `nodejs_compat` flag.
- [x] **G6 The step is isolated.** ✅ Its own folder, Worker, D1 database, branches, two Hyperdrive
  configurations, KV namespace and test cluster. Steps 01 to 08 keep theirs.
- [x] **G7 Human in the loop.** ✅ Claude doesn't commit or push unless the learner asks for this
  step. The resources, the secret, the deploy and anything on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven. New npm packages: `@modelcontextprotocol/ext-apps`,
`react`, `react-dom` (the screens) and four build-only packages (research R1 to R3), pinned. No new
database right: `open_order_form` reads `customers`, `products` and `categories`, which
`stockroom_app` already reads.

## Project Structure

### Documentation (this feature)

```text
specs/step-09-generative-ui-mcp-apps/
├── plan.md              # this file
├── research.md          # R1 to R13
├── data-model.md        # the form's data, the screens' state, the files
├── quickstart.md        # setup, build, tests, live checks
├── contracts/
│   ├── mcp-tools.md     # open_order_form, the links, the three ui:// resources
│   └── screens-and-ci.md  # each screen's states and calls, the build, the budget, CI
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-09-generative-ui-mcp-apps/
├── widgets/                       # the three screens (TSX, DOM types)
│   ├── tsconfig.json              # DOM and JSX, checked by npm run typecheck
│   ├── vite.config.ts             # one single-file build per screen
│   ├── shared/
│   │   ├── use-screen.ts          # useApp, useHostStyles and the latest tool result
│   │   ├── format.ts              # money and dates (pure)
│   │   ├── call-tool.ts           # callServerTool with the error shape every screen shows
│   │   ├── status.tsx             # the live region for errors and success
│   │   └── styles.css             # host variables with light and dark fallbacks
│   ├── orders-table/{index.html, main.tsx, OrdersTable.tsx, paging.ts}
│   ├── sales-chart/{index.html, main.tsx, SalesChart.tsx, bars.ts}
│   └── order-form/{index.html, main.tsx, OrderForm.tsx, form-state.ts}
├── scripts/build-widgets.ts       # npm run build:widgets: build, budget, generated module
├── src/
│   ├── shared/order-rules.ts      # limits used by create_order and the form, no imports
│   ├── sales/order-form-data.ts   # the fixed customer and product queries
│   ├── tools/open-order-form.ts
│   └── widgets/
│       ├── bundles.generated.ts   # written by build:widgets, git-ignored
│       └── resources.ts           # registers the three ui:// resources
├── test/
│   ├── open-order-form.test.ts, widget-resources.test.ts
│   ├── tenancy/cross-tenant.test.ts   # extended
│   └── widgets/                   # run by vitest.widgets.config.ts in Node
│       ├── paging.test.ts, bars.test.ts, form-state.test.ts, format.test.ts
│       └── orders-table.test.tsx, sales-chart.test.tsx, order-form.test.tsx
├── vitest.widgets.config.ts
└── wrangler.jsonc                 # step 09's resources

.github/workflows/step-09-widgets.yml   # at the fork root
```

**Structure Decision**: as step 08, one Worker in the step folder. The screens live in `widgets/`,
outside `src/`, because they run in the host's sandbox, not in the Worker; only their built HTML
enters the Worker, through the generated module. The one module both sides import,
`src/shared/order-rules.ts`, has no imports, so the server's code never reaches a screen.

## Design Notes

### A screen from a tool call

1. The model calls `list_orders`; the guard and `withTenant` work as in step 08, and the result
   carries the text and `structuredContent` as before.
2. The host sees `_meta.ui.resourceUri` on the tool, reads that `ui://` resource once (the same HTML
   for everyone), renders it in its sandbox, and hands the screen the tool's input and result.
3. The screen draws from `structuredContent`. For more (the next page, another grouping, a new
   order) it calls `app.callServerTool`, which the host sends to `/mcp` over the person's own
   connection: the guard checks the token, membership and role again.

### Recording an order from the form

1. `open_order_form` returns customers, products, the currency and today's date.
2. The form checks its fields against `src/shared/order-rules.ts`, then sends one `create_order`
   call; sending stays blocked until the call ends, and for good after a success.
3. On success it shows the order, and tells the model with `app.updateModelContext` (or
   `app.sendMessage` where the host lacks it, research R9). On a refusal it shows the tool's text.

### The live setup (each after a yes, asked together as in step 08)

1. The D1 database (and its sign-in migrations), the KV namespace, the Neon branches `step-09` and
   `step-09-dev`, and the two Hyperdrive configurations.
2. The secret and the deploy.
3. Made-up sign-ups, `db:seed:live`, `db:tenant:saffron:live` and `embed:live`, as in step 08,
   because the new sign-in database gives the companies new IDs.
4. The live checks in claude.ai and ChatGPT (the twelve prompts, the screenshots), then NOTES.md.

### Known limits, for NOTES.md

- The form lists at most 100 customers and 100 products; past that it takes a typed number or code.
- A screen shows what its tool returned when it opened; it does not refresh by itself.
- Hosts differ in what they support (`updateModelContext`, themes, display modes): recorded live.
- Step 08's limits carry over.

## Spec Amendments

None.

## Decisions worth an ADR (only with the learner's consent)

📋 Architectural decision detected: MCP Apps screens built at deploy time into single-file HTML and
embedded in the Worker as a generated module, instead of Workers static assets or reading files at
start-up. Document reasoning and tradeoffs? Run `/sp.adr screens-embedded-at-build`.

## Complexity Tracking

No constitution gate is violated. The second Vitest config exists because React markup renders in
Node, not in the Workers runtime the server's tests need.
