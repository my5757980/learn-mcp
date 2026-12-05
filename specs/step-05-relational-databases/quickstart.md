# Quickstart: Step 05 Relational Databases

Run every command from `step-05-relational-databases/`. Each step that creates something in the
learner's accounts, sets a secret or deploys waits for the learner's yes.

## What you need

- Node 26, which runs the TypeScript scripts directly.
- PostgreSQL 16 or later installed, for its server programs (`initdb`, `pg_ctl`). The tests start a
  throwaway server from them. On this machine they are in `C:\Program Files\PostgreSQL\18\bin`.
  Set `PG_BIN` if yours are somewhere else.
- The Neon project `learn-mcp`, with the branches `step-05` and `dev`. They were made on
  2026-12-05 (research R1).
- Wrangler, signed in to the learner's Cloudflare account, as in step 04.

## First setup, for local work on the `dev` branch

```bash
npm install
# A new sign-in secret, written straight into .dev.vars and never printed, and the local origin
# (without it, the local sign-in would use the deployed address from wrangler.jsonc):
node -e "require('fs').appendFileSync('.dev.vars','BETTER_AUTH_SECRET='+require('crypto').randomBytes(32).toString('base64url')+'\nBETTER_AUTH_URL=http://localhost:8787\n')"
# The dev branch's owner URL, written into .env without printing it:
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string dev --project-id <project id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env
npm run db:migrate                      # applies 0001 to 0006 on dev
npm run db:reader                       # gives stockroom_reader a password; writes DATABASE_URL into .dev.vars
npx wrangler d1 migrations apply learn-mcp-step-05-auth --local
```

## Run it locally

```bash
npm run dev                             # http://localhost:8787/mcp
```

1. Connect the MCP Inspector to `http://localhost:8787/mcp`, and sign up a test account with a
   made-up email.
2. Find its company ID with the query in `contracts/db-scripts.md` (use `--local`).
3. Copy the demo data into that company: `npm run db:seed -- <company id>`.
4. Call `describe_schema`, then `answer_business_question` with `best_customers` and
   `from_month`/`to_month` set to `2026-11`, then `compare_designs` with `revenue_by_city`.

## Test

```bash
npm test          # starts a throwaway Postgres on 127.0.0.1:54329; the first run spends about 25 s on initdb
npm run typecheck
```

**Expected**:
- Every test passes.
- The global setup reports the six migrations applied to a fresh database.
- The read-only tests show `permission denied` for every attempted change.

## Deploy on the `step-05` branch

```bash
npx wrangler d1 create learn-mcp-step-05-auth            # put the new database_id in wrangler.jsonc
npx wrangler d1 migrations apply learn-mcp-step-05-auth --remote
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put BETTER_AUTH_SECRET
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-05 --project-id <project id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env.live
npm run db:migrate:live                 # on the fresh step-05 branch: 6 applied, 0 errors
npm run db:reader:live                  # puts the reader URL into the secret DATABASE_URL, never printed
npx wrangler deploy --dry-run           # size check
npm run deploy                          # https://learn-mcp-step-05.yaseen-fde.workers.dev/mcp
```

Then sign up a test account on the live sign-in page, find its company ID (`--remote`), and run
`npm run db:seed:live -- <company id>`.

## Live checks in claude.ai, Claude Desktop and ChatGPT

Add `https://learn-mcp-step-05.yaseen-fde.workers.dev/mcp` as a connector, sign in with the test
account, and ask (README prompt 7):

1. "How is our sales data organized? Explain the tables and how they connect."
2. "Who bought the most last month?" With data up to November 2026, the model should ask for
   `best_customers` with `2026-11`.
3. "What were our top 5 products from January to June 2026?"
4. "How did revenue go month by month?"
5. "Why did the old spreadsheet show one customer in two different cities?" The model should use
   `compare_designs`.

Then:
- Check every answer against the tool results in `wrangler tail`.
- Save `claude.png` and `chatgpt.png` showing the schema explained and a business question
  answered, with nothing private in them.
- Confirm that steps 01 to 04 still answer at their live addresses.
