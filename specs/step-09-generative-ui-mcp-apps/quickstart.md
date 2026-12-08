# Quickstart: Step 09 Generative UI with MCP Apps

Run every command in `step-09-generative-ui-mcp-apps/`. Secrets stay in the git-ignored `.dev.vars`,
`.env`, `.env.live` and `.env.test`.

## 1. Set up the copy

1. Copy step 08 (AGENTS.md "Copying a step"), rename `step-08` to `step-09`, set
   `compatibility_date` to the UTC day, and use the test port 54333 and the test cluster
   `learn-mcp-step-09-pg`.
2. `npm install`, then `.env.test` with `PG_BIN` as in step 08.
3. `npm run typecheck`, then every step 08 test file, one at a time: all must pass before anything
   new is added.

## 2. Build and test the screens

```bash
npm run build:widgets      # three files, each under 500 KB, and the generated module
npm run typecheck          # server and widgets/
npx vitest run --config vitest.widgets.config.ts   # the screens, in Node
npx vitest run test/open-order-form.test.ts         # then each server file, one at a time
```

## 3. Look at a screen before deploying

`npm run dev`, then the MCP Inspector on `http://localhost:8787/mcp`: `tools/list` shows the three
links, `resources/read` returns each screen's HTML, and each tool's text answer is complete without
a screen.

## 4. Live setup (after the learner's one yes)

As step 08's quickstart, for step 09: the D1 database and its migrations, the KV namespace, the
Neon branches `step-09` and `step-09-dev` (if the free plan's 10 branches are full, the learner
deletes an old development branch first), the two Hyperdrive configurations, `BETTER_AUTH_SECRET`,
`npm run deploy`, then made-up sign-ups, `db:seed:live`, `db:tenant:saffron:live` and `embed:live`.

## 5. Check in Claude and ChatGPT

Connect `https://learn-mcp-step-09.<subdomain>.workers.dev/mcp` as a made-up member (ChatGPT: Allow
once, then @ the plugin in each chat; Claude Desktop: quit fully after a redeploy). Try:

| # | Prompt | Expect |
| --- | --- | --- |
| 1 | Show me our latest orders. | table |
| 2 | List the orders customer 12 placed in November 2026. | table, filters shown |
| 3 | Which orders included product P-03 this year? | table |
| 4 | How did our sales go month by month this year? | chart |
| 5 | Which products bring in the most revenue? | chart |
| 6 | Who are our five best customers by revenue? | chart |
| 7 | I want to enter a new order. | form |
| 8 | Open the order form so I can record a sale. | form |
| 9 | Let me place an order for a customer. | form |
| 10 | What's the biggest discount I can give a new customer? | no screen |
| 11 | Which tables does our database have? | no screen |
| 12 | Who are the members of my company? | no screen |

Then: "Show more orders" in the table, another grouping in the chart, a two-line order from the
form (then ask "what did I just order?"), dark mode, the keyboard only, and a second company's
member seeing only their own data. Record each result and every difference between the clients in
NOTES.md, and save `claude.png` and `chatgpt.png` cropped to the chat.
