# Research: Step 09 Generative UI with MCP Apps

Sources: the step README (not its practice questions), AGENTS.md, the vendored `build-mcp-app` skill
and its `payload-budgeting.md`, the ext-apps docs through Context7 (v2.0.3, the closest indexed to
2.0.4), and `npm view` on 2026-12-07. Where the vendored skill shows MCP SDK v1 imports, the step
follows AGENTS.md and the ext-apps docs, which use SDK v2.

## R1. The MCP Apps SDK on an SDK v2 server

- **Decision**: `@modelcontextprotocol/ext-apps` 2.0.4. On the server, `registerAppTool`,
  `registerAppResource` and `RESOURCE_MIME_TYPE` (`text/html;profile=mcp-app`) from
  `@modelcontextprotocol/ext-apps/server`, with step 08's `McpServer` from `@modelcontextprotocol/server`.
  In the screens, `useApp` and `useHostStyles` from `@modelcontextprotocol/ext-apps/react`.
- **Rationale**: 2.0.4's peers are `@modelcontextprotocol/server`, `core` and `client` `^2.0.0` and
  `zod ^4.2.0`, which step 08 already has (2.4.0, Zod 4.6.7), so no SDK v1 enters. The helpers keep
  the `_meta.ui.resourceUri` key and the MIME type in step with the standard.
- **Alternatives**: writing `_meta` and the MIME type by hand (works, but drifts from the standard);
  the skill's v1 imports (forbidden by AGENTS.md).
- **Check when building**: the helpers' exact signatures and whether `useApp` connects by itself,
  against the installed 2.0.4 types, since the docs served were 2.0.3.

## R2. Building a screen

- **Decision**: Vite 8.4.1 with `vite-plugin-singlefile` 2.3.4: one build per screen, from its
  `index.html`, inlining all JavaScript and CSS into one HTML file. React and React DOM 19.3.1. No
  `@vitejs/plugin-react`: it adds Fast Refresh for development, which a production build doesn't use;
  Vite's own transform compiles TSX with the automatic JSX runtime.
- **Rationale**: the ext-apps examples build this way; the sandbox's default CSP blocks loading
  scripts from anywhere, so everything must be inside the file. 8.4.1 is the Vite that Vitest 5.1.2
  already installed, so one copy serves both.
- **Alternatives**: the skill's start-up inlining of `app-with-deps` (it reads files at start-up,
  which a Worker can't, and React would still need a bundler); a hand-written esbuild script.

## R3. Getting the screens into the Worker, and their budget

- **Decision**: `scripts/build-widgets.ts` (`npm run build:widgets`) builds the three screens, fails
  when one passes **500 KB** before compression (naming the screen and its size), and writes
  `src/widgets/bundles.generated.ts` (git-ignored) with each screen's HTML as a JSON-escaped string,
  its size and a short content hash. The `ui://` address carries the hash
  (`ui://stockroom/orders-table-<hash>.html`), so a host that cached an older screen fetches the new
  one. `dev`, `test`, `typecheck` and `deploy` run `build:widgets` first.
- **Rationale**: a module works the same in Wrangler's bundle and in Vitest; the hash answers the
  skill's warning that Claude Desktop caches UI resources hard. React DOM and the SDK are about
  250 KB minified, so 500 KB leaves room for the screen's own code; the real sizes go in NOTES.md.
- **Alternatives**: importing `.html` as a text module (Wrangler and Vitest treat it differently);
  Workers static assets (a binding and a public URL the screens don't need); a fixed `ui://` address
  (stale screens after a deploy).

## R4. One set of order rules for the tool and the form

- **Decision**: `src/shared/order-rules.ts`, with no imports, holds the order limits (1 to 20 lines,
  quantities 1 to 1,000, the customer number range, the product code and date patterns).
  `create_order` and the form both import it; the old modules re-export what moved, so no other
  import changes.
- **Rationale**: the form's checks can't drift from the tool's, and nothing of the server reaches the
  screen's bundle.
- **Alternatives**: copying the numbers into the form with a test that compares them; letting the
  form import the tool's module (it imports `cloudflare:workers`).

## R5. Testing the screens

- **Decision**: a second config, `vitest.widgets.config.ts`, runs `test/widgets/` in Node: the pure
  modules (paging, bars, form state, formats) directly, and each component rendered to static HTML
  with `react-dom/server`, to check headers, labels, empty states, the chart's text alternative, and
  that a name with markup appears as text. `npm test` runs the Workers tests, then this config. The
  Workers config excludes `test/widgets/`.
- **Rationale**: no DOM library or extra test package; the click paths are pure functions here, and
  the live checks cover the host.
- **Alternatives**: jsdom or happy-dom with Testing Library (three more packages); rendering React
  inside workerd (not what the screens run in).

## R6. Tenant isolation for the screens

- **Decision**: no new mechanism. A screen's `callServerTool` goes through the host to `/mcp` with the
  person's own token, so step 07's guard rebuilds the tenant context and checks membership and role
  for every call. `open_order_form` reads with `withTenant(ctx, env, "read", …)` and `org_id = $1` in
  each query. The served screens are compared for two companies in the tests.
- **Rationale**: the screen is just another client of the same tools; the company never comes from
  the screen.
- **Alternatives**: a screen token or a per-company screen (more to secure, nothing gained).

## R7. Letting the model pick the screen

- **Decision**: each description starts with what appears ("Shows the orders in a table…", "Shows a
  bar chart…", "Opens a form…") and when to use it; `open_order_form` says not to call `create_order`
  for an order the person is entering in the form; `create_order` gains one sentence pointing to the
  form. Twelve prompts in NOTES.md check the result in each client.
- **Rationale**: the model sees only names and descriptions when it chooses (the skill's "tool
  description must mention the widget").
- **Alternatives**: one tool with a `view` argument (one screen per tool is clearer to the model).

## R8. A text answer behind every screen

- **Decision**: `list_orders` and `get_sales_summary` keep their text and structured results.
  `open_order_form`'s text lists the customers and products compactly and says how to order in words.
- **Rationale**: hosts without the apps surface ignore `_meta.ui` and show the text (the skill and
  book lesson 20.9); SC-004 asks for every fact as text.

## R9. Telling the model about a new order

- **Decision**: after `create_order` succeeds, the form calls `app.updateModelContext` with one line
  (order number, customer, total) when the host lists that capability, and `app.sendMessage` with the
  same line otherwise. Which one each client used goes in NOTES.md.
- **Rationale**: the order was made by the screen, not the model, so the model needs telling;
  `updateModelContext` does it without a visible message.
- **Check when building**: the capability's name in the host capabilities type.

## R10. Theming

- **Decision**: `useHostStyles(app)` applies the host's theme, CSS variables and fonts. `styles.css`
  sets fallbacks for every variable used, with `light-dark()` and `color-scheme`, so a host that sends
  nothing still gets readable light and dark screens (contrast at least 4.5 to 1).
- **Rationale**: the ext-apps theming guidance: views set fallbacks for the variables they use.

## R11. Accessibility

- **Decision**: native elements first. The table: a caption, `th` with `scope`, a button for more. The
  chart: an SVG with `role="img"` and a label that sums it up, followed by the same numbers in a
  table. The form: a label for every field, the lines in a `fieldset`, errors tied to their fields,
  one `aria-live` status for sending, success and refusals, and the send button disabled while a call
  is in flight. Colour is never the only signal (large orders also say "large").
- **Rationale**: FR-016 to FR-019 and SC-006, with the least code.

## R12. The live setup

- **Decision**: as step 08, after one yes: D1 `learn-mcp-step-09-auth` with the sign-in migrations,
  a KV namespace, the Neon branches `step-09` (from `step-08`) and `step-09-dev` (from `step-08-dev`),
  Hyperdrive for `neondb` and `tenant_saffron` on `step-09`, `BETTER_AUTH_SECRET`, the deploy, then
  made-up sign-ups, `db:seed:live`, `db:tenant:saffron:live` and `embed:live`.
- **Constraint**: Neon's free plan allows 10 branches per project, and step 08 left 9. If the two new
  branches don't fit, the learner deletes an old development branch (the learner deletes branches);
  live servers use only the `step-NN` branches.

## R13. CI

- **Decision**: `.github/workflows/step-09-widgets.yml`, a copy of step 08's workflow for the step 09
  folder: PostgreSQL 16 with pgvector, `npm ci`, `npm run typecheck` (which builds the screens) and
  `npm test` (both configs, the question set included).
- **Rationale**: FR-022; a pushed tag runs it too, as step 08's first runs showed.

## Changed while building

- **R1, checked against the installed 2.0.4 types (T006)**: `registerAppTool(server, name, config,
  callback)` takes the usual tool settings plus a required `_meta.ui.resourceUri`, and also writes
  the older `_meta["ui/resourceUri"]` key for older hosts. `registerAppResource(server, name, uri,
  config, read)` defaults the MIME type. `useApp` makes the `postMessage` connection to the host and
  connects by itself; handlers set in its `onAppCreated` are in place before it connects, so the
  first tool result can't be missed. `useHostStyles(app, context)` applies the host's variables,
  theme (through `color-scheme`) and fonts.
- **R9 (T006)**: the host lists `updateModelContext` and `message` in its capabilities
  (`app.getHostCapabilities()`), each with the content types it takes. The form uses the first when
  the host lists it, else the second.
- **Compatibility date (T002)**: 2026-12-06, as in step 08. The installed workerd (1.20261129.1)
  can't start with 2026-12-07, the day this step was made.
- **No `widgets/vite.config.ts` (T008)**: the build script gives Vite's `build()` the same settings
  for each screen, so they live in one place.
- **The order rules' test is `test/widgets/order-rules.test.ts` (T007)**: it runs in Node, where it
  can read the module's source to check that it imports nothing.
