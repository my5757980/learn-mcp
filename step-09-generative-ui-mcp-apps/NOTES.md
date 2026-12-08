# Step 09 notes: Generative UI with MCP Apps

**Live MCP server:** https://learn-mcp-step-09.yaseen-fde.workers.dev/mcp

This is Stockroom's multi-tenant server from step 08 with three screens the chat can show: an
orders table for `list_orders`, a sales chart for `get_sales_summary`, and an order form opened by
the new `open_order_form` tool, which records the order itself through `create_order`. The screens
are React, built with Vite into one HTML file each and served as `ui://` resources with the
standard `@modelcontextprotocol/ext-apps` APIs only, so the same server works in Claude and
ChatGPT. Every tool still returns its full text answer, so a client without screens loses only the
picture. The design is in `specs/step-09-generative-ui-mcp-apps/` (spec, plan, research, data
model, contracts and tasks).

## README prompt 3: the screen build

`npm run build:widgets` (`scripts/build-widgets.ts`) builds each screen in `widgets/` with Vite and
`vite-plugin-singlefile` into one HTML file with its script and styles inside, checks it against a
500 KB budget, and writes `src/widgets/bundles.generated.ts`, which the Worker serves the screens
from. Each screen's address ends in a hash of its file, so a new build is a new address and no
client keeps an old copy. `dev`, `test`, `typecheck` and `deploy` run the build first.

| Screen | Size of its one HTML file |
| --- | --- |
| Orders table | 452.2 KB |
| Sales chart | 453.4 KB |
| Order form | 458.6 KB |

About 448 KB of each is the same: React DOM, the MCP client inside the ext-apps `App`, and Zod,
which the client uses to check messages. Research R3 guessed 250 KB; the real floor is higher, so
the budget stays at 500 KB and `test/widgets/budget.test.ts` fails a build over it.

## README prompt 6: letting the model choose

Each linked tool's description now starts with what appears and when it fits ("Shows the orders in
a table…", "Shows a bar chart…", "Opens a form…"), and `create_order` says to call
`open_order_form` when the person wants to pick from a list (research R7).

The live results, on 2026-12-08, each prompt in a new chat: claude.ai as the shared company's
made-up admin (model Haiku 5.5, the account's default; permission mode Auto), and ChatGPT as
Saffron Retail Group's made-up admin (the plugin picked with @). `wrangler tail` showed every tool
named here.

| # | Prompt | Expect | Claude | ChatGPT |
| --- | --- | --- | --- | --- |
| 1 | Show me our latest orders. | table | table (`list_orders`) | table (`list_orders`) |
| 2 | List the orders customer 12 placed in November 2026. | table, filters shown | table, "customer 12, from 2026-11-01, to 2026-11-30" | table, the same filters |
| 3 | Which orders included product P-03 this year? | table | table, "product P-03, from 2026-01-01" | table, "product P-03, from 2026-01-01" |
| 4 | How did our sales go month by month this year? | chart | chart by month (`get_sales_summary`) | chart by month (`get_sales_summary`) |
| 5 | Which products bring in the most revenue? | chart | chart by product | **no screen**: `answer_business_question` |
| 6 | Who are our five best customers by revenue? | chart | **no screen**: `answer_business_question` | **no screen**: `answer_business_question` |
| 7 | I want to enter a new order. | form | form (`open_order_form`) | form (`open_order_form`) |
| 8 | Open the order form so I can record a sale. | form | form | form |
| 9 | Let me place an order for a customer. | form | form | form |
| 10 | What's the biggest discount I can give a new customer? | no screen | no screen (`search_sales_policy`) | no screen (`search_sales_policy`) |
| 11 | Which tables does our database have? | no screen | no screen (`describe_schema`) | no screen (`describe_schema`) |
| 12 | Who are the members of my company? | no screen | no screen (`list_company_members`) | no screen (`list_company_members`) |

Claude chose as expected 11 times out of 12, and ChatGPT 10. Every miss is a ranking question:
step 05's `answer_business_question` has questions named `top_products` and `best_customers`, which
match those prompts word for word, so the model took that text answer over the chart. The answers
were right, only without a picture. The next thing to try is one sentence in that tool's description
sending a request for a chart to `get_sales_summary`, then the same twelve prompts again (a
redeploy, so only with the learner's yes).

## Checking the screens before going live

Each built screen was loaded into a stand-in host on this computer (the ext-apps `AppBridge`, made-up
data, the screen's own calls answered after a short wait, or refused), then driven with Playwright:
at 320 and 760 pixels wide, with the keyboard only, in light and dark, and with the computer's theme
opposite to the host's. The stand-in lived outside the repo. What it found is in "Mistakes and how
they were fixed" below.

## Going live

After the learner's yes to the step's own resources only ("Sirf step-09"), on 2026-12-08:

- **Neon**: the branch `step-09`, made from `step-08`, with `neondb` and `tenant_saffron` both at 14
  migrations. There is no `step-09-dev`: the screens were checked in the stand-in host instead.
- **Cloudflare**: the D1 database `learn-mcp-step-09-auth` with sign-in migrations 0001 and 0002, a KV
  namespace, two Hyperdrive configurations with query caching off (the shared branch and Saffron's
  database), and `BETTER_AUTH_SECRET` set with `wrangler secret put`. Their IDs are in
  `wrangler.jsonc`; none is step 08's.
- **The deploy**: version `2bddd33d-155a-4b06-9be3-0faa0f816ede`, 5,460.68 KiB (1,119.82 KiB
  gzipped), starting in 297 ms. Without a token `/mcp` answers 401 with the pointer to its sign-in.
  Steps 01 to 03 still answer 200 and steps 04 to 08 401, so the earlier steps stay live for grading.
- **Two made-up admins**: one of a shared-tier company (200 seeded orders, in PKR) and one of Saffron
  Retail Group (its own database, 201 orders, in AED). A script signed in as each and found 16 tools,
  the three screen links under both keys, the three screens byte for byte the same as this
  computer's build, and `open_order_form` answering with 32 customers and 27 products in 2.2 to 2.8
  seconds.
- **The redeploy after the reviews**: with the learner's yes, version
  `d8fa46e9-a677-483f-b532-9037fd25810c`, 5,462.22 KiB (1,120.31 KiB gzipped), starting in 155 ms.
  The same script, as the shared company's admin, found 16 tools and the three new screens byte for
  byte the same as this computer's build. `open_order_form` answered in 2.0 seconds. The checks in
  claude.ai and ChatGPT below were made with the first version.

### In claude.ai and ChatGPT

- **claude.ai**: the custom connector "Stockroom step 09", signed in as the shared company's admin.
  The other Stockroom connectors were off during the checks and were turned back on after them.
- **ChatGPT**: a custom MCP server created as a plugin, signed in as Saffron Retail Group's admin,
  who belongs to two companies, so the sign-in asked which one the connection was for.
- **Proof**: `npx wrangler tail learn-mcp-step-09 --format json` logged every call: 32 tool calls,
  all 200, each with its tool's name, the screens' own calls included.
- **The test browser's sign-in**: this computer's network resets Chrome's encrypted hello to
  `workers.dev`, so the Playwright browser couldn't open the sign-in pages. A small forwarder on
  127.0.0.1, outside the repo, passed those pages' requests to the server, and the made-up passwords
  went from a local file into the form without being printed. The chats themselves need no such
  help: the clients reach the server from their own clouds.

| Check | claude.ai | ChatGPT |
| --- | --- | --- |
| "Show more orders" | 20 rows became 40; the focus stayed on the button; "40 orders shown. More follow." | 10 rows became 20, the same way |
| Another grouping | Product: "Sales by product shown: 12 groups, 13 more groups not shown." | Customer: "12 groups, 20 more groups not shown." |
| A two-line order from the form | Order 1201, 2 lines, PKR 7,850.00; the focus moved to the saved order's heading | Order 1202, 2 lines, AED 3,690.00, with no approval asked |
| "What did I just order?" | Order 1201, the customer and city, the date, 2 lines and the total | The same for order 1202 |
| Dark mode | The screen followed the host: `data-theme="dark"`, its own dark background, light text | not checked |
| Keyboard only | A ring on every stop; adding a line moved the focus to its product, removing it to the line before | not checked |
| Tenant isolation | Only the shared company's orders in PKR, its 10 percent first-order discount, one member | Only Saffron's orders in AED, its 5 percent first-order discount, one member |

Both companies have an order 1201, and they are different orders: the shared company's was recorded
from the form in claude.ai, Saffron's in an earlier step's checks. Neither person saw the other's.

## Mistakes and how they were fixed

- **The machine shut down twice while copying step 08 and installing packages.** Files that hadn't
  been written to disk yet came back full of zero bytes: 61 copied files, then 7 files in
  `node_modules`. They were found by a scan for files of zeros, copied again from step 08, and
  `npm ci` reinstalled the packages. Since then the disk cache is flushed after important writes.
- **The first screens were 448 KB, not the 250 KB research R3 expected.** Measured the parts: React
  DOM, the MCP client and Zod. Marking the SDK as free of side effects saved only 7 KB, so the
  budget stayed at 500 KB (above).
- **Field borders were too faint.** `test/widgets/contrast.test.ts` found the light theme's border at
  2.6 to 1 against the background, and dark's at 2.9 to 1 on the grey rows, under the 3 to 1 a
  control's edge needs. The borders are now `#71717a` (light) and `#8a8a93` (dark).
- **A dark chat got a white screen.** Vite 8 builds CSS for Chrome 111 and Safari 16.4 by default,
  which are older than `light-dark()`, so its minifier rewrote every colour to follow the computer's
  theme instead of the host's. The stand-in host said dark and the page still computed white. The
  build now targets the first versions with `light-dark()` (Chrome 123, Firefox 120, Safari 17.5),
  and `test/widgets/budget.test.ts` fails a build that loses it.
- **At 320 pixels the screens were wider than the chat.** A select with a long product name widened
  the one-column grid and cut off the right edges, and the orders table's caption scrolled away with
  the table. The column is now `minmax(0, 1fr)`, the table's title shows above its scrolling box (the
  caption stays for screen readers), dates stay on one line, and long row headings wrap.
- **The keyboard lost its place.** Removing a line, sending the order (the form locks while it
  sends), a refusal, and the last page of orders (its button goes away) each dropped the focus to the
  top of the page. Now a new or removed line moves the focus to the right line's product, a saved
  order takes it to its heading, a refusal returns it to the record button, and the last page puts
  it on the table. Chromium's date field also has a calendar button that showed no focus ring; the
  field now shows the ring while any part of it has the focus.

## Review rounds

**Round 1 was a second Claude agent, read only (2026-12-08).** It read the code, tests and
contracts without running anything, and found two medium and four low problems. Each one was
checked against the code before it was fixed. Each fix came with a test that failed first.

| Found | What was done |
| --- | --- |
| Medium: a screen's call that got no answer (a timeout, a lost connection) said "didn't reach the server". It also unlocked the order form, so pressing Record again could save the same order twice, because `create_order` makes a new order on every call. | Fixed. The screens now say "No answer came back from the server", with the error's words. The table and the chart add "Try again". The form locks for good and says to ask in the chat for the newest orders before recording again. |
| Medium: the chart keyed its bars and rows by "name, city". Two customers can share both, because only the email must be unique. React could then leave an old row behind after a regrouping. | Fixed. Keys now come from the month, product code or customer number. A customer's label starts with their number (`#1 Ali Traders, Karachi`), as in the tool's text. |
| Low: the form left `order_date` out when it was today. A form left open past midnight (UTC) would then save the next day's date. | Fixed: the form always sends the date it shows. |
| Low: the form didn't check product codes against the rule it shares with `create_order`. | Fixed in the form. The catalog's codes come only from the migrations and the seed, and they all pass. |
| Low: a person in two companies could connect again as the other company, then press Record on an old form and save the order there. | Not fixed; see Known limits. |
| Low: a stopped model call left "Loading…" on screen forever, and a regrouping dropped the model's `limit`. | Fixed. Each screen now listens for `toolcancelled` and says the call was stopped. A regrouping keeps the limit. |
| The tests passed even though the screens' arguments were never sent to the real tools. | Two new test files. `test/screen-arguments.test.ts` sends each screen's arguments to the real tools. `test/widgets/call-tool.test.ts` checks the no-answer path. |

After the fixes the whole suite passed: 57 server test files (799 tests) and 10 screen test files
(113 tests), and both type checks. The fixes went live in the redeploy (Going live, above).

**Round 2 was Codex CLI, review only (2026-12-08).** It reviewed a copy of the step's committable
files, without `.dev.vars`, the `.env` files, `node_modules` or the bootcamp's README, in Codex's
read-only sandbox. It reported no confirmed findings. Two caveats:

- **The review was light.** This computer's Codex settings ran it with reasoning effort "none", and
  it read 35 files in under two minutes.
- **The sandbox didn't hold it.** Codex's shell couldn't start in the Windows sandbox, so it read the
  files through a Node tool it has, and that tool runs outside the sandbox. Its record shows it only
  read files inside the copy. So the real guard was the copy without secrets, not the "review only"
  rule in the prompt.

## Fixed, approved-parts and open screens (book lesson 20.10)

This step builds **fixed** screens. Each of the three is designed and tested ahead of time, and the
model's only choices are which tool to call and with what arguments; the screen then draws that
tool's data. Step 19 moves to screens **composed from approved parts**, where the model arranges
parts it is allowed to use. **Open** screens, where the model writes its own HTML, are left out
because they are hard to keep safe. The fixed kind is the easiest to test and to keep accessible: the
keyboard, contrast and width checks above cover every screen a person can ever see.

## Claude and ChatGPT compared

- **Picking the plugin**: claude.ai uses every connector that is on; in ChatGPT the person types @
  and picks the plugin in each chat.
- **Page size**: ChatGPT's model asked `list_orders` for 10 orders a page and Claude's for 20, so
  "Show more orders" added 10 rows in one and 20 in the other. The screen follows the tool's
  arguments.
- **The screens' own calls**: neither client asked for approval when the order form recorded an
  order. claude.ai ran in permission mode Auto, and ChatGPT's plugin kept its default setting.
- **Telling the model**: both answered "What did I just order?" from the line the form sends, with
  the number, customer, date, line count and total, and both said the product names weren't in it.
- **A reloaded chat**: ChatGPT draws the form again from the tool's first answer, so a saved order
  shows as an empty form after a reload. The order itself is saved and listed by `list_orders`.
- **Where calls ran**: claude.ai's through Dallas, ChatGPT's through Mumbai; the order form opened in
  about 1 second from claude.ai and 1.5 to 2.7 seconds from ChatGPT.

## How to run and test

From `step-09-generative-ui-mcp-apps/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- `npm run build:widgets` builds the three screens and fails one over 500 KB. `dev`, `test`,
  `typecheck` and `deploy` run it first.
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`. Then
  `npm run typecheck` (the server, and the screens with `widgets/tsconfig.json`) and `npm test` (the
  Workers suite, then the screens' suite in Node). On a small computer run one file at a time with
  `npx vitest run <file>` or `npx vitest run --config vitest.widgets.config.ts`, never two runs at
  once: they share the test database.
- `npm run dev` serves the Worker on http://localhost:8787 for the MCP Inspector at `/mcp`. It needs a
  development branch: `.env.example` names `step-09-dev`, which this fork doesn't have yet, so make it
  from `step-09` first (only with the learner's yes) or point the local strings at another database.
- The `:live` scripts are step 08's, pointed at the `step-09` branch through `.env.live`.
- `npm run deploy` publishes `learn-mcp-step-09`, only with the learner's yes.

## Known limits

- **Ranking questions** go to `answer_business_question` more often than to the chart (above).
- **The form tells the model** the order's number, customer, date, line count and total, but not its
  products, so "what did I order?" can't name them without a `list_orders` call.
- **A saved order doesn't survive a reload in ChatGPT**: the screen keeps it only in its own memory
  while it is open, and this step uses nothing client-specific to keep it longer.
- **The form lists at most 100 customers and 100 products** (`FORM_LIST_LIMIT`; these companies have
  32 and 27). A bigger company would need a search field, which this step doesn't have.
- **The form isn't tied to the company it opened for.** Say a person belongs to two companies. They
  connect again as the other company while an old form is still in the chat, then press Record. The
  form sends its customer number and product codes to the new company, where they may mean someone
  else. The orders table's cursor is bound to its company; the form has nothing like that yet.
- **The server can also be unsure whether an order was saved** (the database connection dropped
  while saving). That answer comes back as a refusal, so the form stays editable. Its words say to
  check the newest orders first.
- **The form's today is the day it opened.** After midnight (UTC) it still won't take the new day's
  date, so open the form again for that.
- **`open_order_form`'s text leaves product codes unquoted.** Today's codes all match the shared rule.
  A later step that imports codes should quote any odd ones, as `get_sales_summary` does.
- **Size**: each screen is about 450 KB, almost all of it React DOM, the MCP client and Zod. The
  budget stays at 500 KB.
- **Checked by hand in one browser**: dark mode and the keyboard were checked live in claude.ai
  only, and on every screen in the stand-in host. Claude Desktop wasn't tried.
- **Step 08's limits carry over**, such as the company filter coming after the search index's scan.

## Credits

- **Neon and Cloudflare**: Claude made the `step-09` branch with Neon's command-line tool, and the D1
  database, KV namespace and both Hyperdrive configurations, set the secret and deployed the Worker,
  after the learner's yes. Only the learner deletes branches.
- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-09-generative-ui-mcp-apps/`, which the learner approved.
- **The screens** use React and the standard `@modelcontextprotocol/ext-apps` APIs, built with Vite
  and `vite-plugin-singlefile`.
- **The data** is step 05's made-up demo data and step 08's policies. Every name in it is made up,
  and so are the test accounts.

## Submission checklist

- [x] Fork synced with the bootcamp repo: on 2026-12-08 `main` had every commit of the bootcamp's
  `main` (none behind)
- [x] All code in `step-09-generative-ui-mcp-apps/` and pushed: done on 2026-12-08 by Claude, at the
  learner's request. The step, its spec, its prompt records and its CI workflow went in one commit,
  pushed to the fork only
- [x] No secrets committed: `.dev.vars.example` only. On 2026-12-08 a scan of the files to commit
  found no secret, no ignored secrets file and no file of zero bytes
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: each company's admin saw only that company's data, in both clients, and the
  cross-tenant suite covers the three screens and the tools they call
- [x] Works in claude.ai
- [x] Works in ChatGPT
- [x] `claude.png` (the chart) and `chatgpt.png` (the orders table) in this folder, cropped to the
  chat; `claude-form.png` and `claude-dark.png` show the saved order and dark mode
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three picks, below
- [x] Tagged `step-09-done` and pushed: done on 2026-12-08
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

- What I learned: A tool is linked to a `ui://` screen. The host shows that screen in a sandboxed
  frame, and the screen calls the tools back through the host, with my own sign-in.
- What was hard and how I got past it: The review caught that when an answer was lost, the order
  form unlocked again, so the same order could be saved twice. I wrote the test first, then made "no
  answer came back" the form's own final state.
- What I will learn next on my own: Binding the order form to its company, so it records an order
  only in the company it was opened for.
