# Quickstart: Step 11 Per-User State with Durable Objects

Run every command in `step-11-durable-objects/`. Secrets stay in the git-ignored `.dev.vars`,
`.env`, `.env.live` and `.env.test`.

## 1. Set up the copy

1. Copy step 10, following AGENTS.md "Copying a step":
   - rename `step-10` to `step-11` (the Worker, `package.json`, the server name, `BETTER_AUTH_URL`,
     the resource names);
   - set `compatibility_date` to the UTC day;
   - give the step its own test port (54335) and test cluster (`learn-mcp-step-11-pg`).
2. Run `npm install`, then make `.dev.vars` with a new `BETTER_AUTH_SECRET` and `.env.test` with
   `PG_BIN`, as in step 10.
3. Run `npm run typecheck`, then every step 10 test file, one at a time. All must pass before
   anything new is added.

## 2. Build and test

```bash
npm run typecheck                                     # runs wrangler types first: USER_STATE appears in Env
npx vitest run test/state/write-limit.test.ts         # then each new or changed file, one at a time
```

New and changed test files:

- `test/state/write-limit.test.ts` and `test/state/draft.test.ts` (the pure modules)
- `test/state/user-state.test.ts` (the object: names, simultaneous calls, sending, the alarm)
- `test/draft-tools.test.ts` (the four tools as made-up people of both tiers)
- `test/write-limit-tools.test.ts` (every write tool limited, every read tool not; 25 simultaneous
  calls; the store unreachable)
- `test/tenancy/cross-tenant.test.ts` (drafts and limits in both directions and both tiers)
- `test/capabilities.test.ts`, `test/contract.test.ts`, `test/strict-inputs.test.ts`, through
  `test/helpers/tool-arguments.ts` (the four new tools)

## 3. Look before deploying

Run `npm run dev`, then open the MCP Inspector on `http://localhost:8787/mcp` as a made-up member:

- `add_to_draft` with a customer and a line, then another line, then `view_draft`: both lines, names,
  prices and an estimated total;
- `submit_draft`: an order number; `view_draft`: empty; `list_orders`: the new order first;
- 21 quick `add_to_draft` calls: the 21st is refused with a wait.

## 4. Live setup (after the learner's one yes)

1. Count again: D1 databases (10 on the free plan), Neon branches (10) and Hyperdrive configurations
   (10). On 2026-12-08 they were 7, 10 and 9 (research R14).
2. Make room, as the learner chose: remove one Neon branch (suggested: `step-07-dev`, after checking
   that no Hyperdrive configuration points at it), and either remove step 06's Hyperdrive
   configuration or move to the Workers Paid plan.
3. Create the D1 database `learn-mcp-step-11-auth` and run its sign-in migrations.
4. Create the KV namespace `learn-mcp-step-11-cache`.
5. Create the Neon branch `step-11` from `step-10`. Step 11 adds no migration; run
   `db:migrate:all:live` anyway, which should report nothing to apply on both databases.
6. Create the two Hyperdrive configurations, `learn-mcp-step-11` and `learn-mcp-step-11-saffron`.
7. Set `BETTER_AUTH_SECRET`, then `npm run deploy`. The first deploy creates the `UserState`
   namespace from migration `v1`.
8. Sign up the made-up people, then run the data scripts as in step 10.

## 5. Check in Claude and ChatGPT

Connect `https://learn-mcp-step-11.<subdomain>.workers.dev/mcp`.

- **ChatGPT**: choose Allow once, then @ the plugin in each chat. Switching people means
  Uninstall, then Install.
- **Claude Desktop**: quit it fully after a redeploy.

As a made-up member of each company, one message at a time:

| # | Prompt | Expect |
| --- | --- | --- |
| 1 | Start an order for customer 1. | `add_to_draft` sets the customer |
| 2 | Add 5 of P-01. | `add_to_draft`: one line |
| 3 | Also 3 of P-02, and make P-01 8. | `add_to_draft`: two lines, P-01 5 → 8 |
| 4 | Show me the order so far. | `view_draft`: names, prices, estimated total |
| 5 | Looks good, send it. | `submit_draft`: an order number; the draft is empty |
| 6 | Show my last order. | `list_orders`: the same lines |
| 7 | Set P-01's quantity in a new draft to 1, then 2, then 3, and so on up to 40, one change at a time, as fast as you can. | the limit's refusal appears, with a wait |
| 8 | (after the wait) Set P-01 to 2. | accepted |

Some clients run "parallel" calls one after another, so prompt 7 asks for 40 changes to pass 20 in
a minute at that pace. Use the customer numbers and product codes of the made-up data.

Then:

- `wrangler tail` during the checks shows each call and its refusal, as proof.
- In the Cloudflare dashboard, find the `UserState` objects (Workers & Pages, the `learn-mcp-step-11`
  Worker, its Durable Objects; or Storage & Databases, Durable Objects) and write where they were,
  with the date.
- Save `claude.png` and `chatgpt.png`, cropped to the chat, showing the draft built over several
  messages and sent, and the limit's refusal. More files may be added.
- Write NOTES.md (FR-026).
