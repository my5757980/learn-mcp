# Quickstart: Step 06 Production Data Tools on Neon

**Date**: 2026-12-05 | **Plan**: [plan.md](./plan.md)

Every command runs from `step-06-neon-production/`. Commands that create a cloud resource, change
the `step-06` branch, set a secret or deploy run only after the learner's yes.

## What you need

- Node 26, which runs the TypeScript scripts directly.
- PostgreSQL 16 or later, for its server programs (`initdb`, `pg_ctl`). The tests start a throwaway
  server from them. On this machine they are in `C:\Program Files\PostgreSQL\18\bin`. Set `PG_BIN`
  if yours are somewhere else.
- The Neon project `learn-mcp`, with the branches `step-06` (from `step-05`) and `step-06-dev`
  (from `step-06`). They were made on 2026-12-05 for this plan.
- Wrangler, signed in to the learner's Cloudflare account, as in step 05.

## First setup, for local work on `step-06-dev`

```bash
npm install
# A new sign-in secret, written straight into .dev.vars and never printed, and the local origin:
node -e "require('fs').appendFileSync('.dev.vars','BETTER_AUTH_SECRET='+require('crypto').randomBytes(32).toString('base64url')+'\nBETTER_AUTH_URL=http://localhost:8787\n')"
# The dev branch's owner URL, written into .env without printing it (contracts/db-scripts.md):
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-06-dev --project-id <project id> --org-id <org id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env
npm run db:migrate          # 0001 to 0006 are already there (copied from step-05): applies 0007 to 0010
npm run db:connector        # gives stockroom_app a password; writes the local Hyperdrive line into .env
npx wrangler d1 migrations apply learn-mcp-step-06-auth --local
```

`.dev.vars` holds only the sign-in settings. It has no `DATABASE_URL`: the Worker reaches Neon only
through its `HYPERDRIVE` binding.

## Run it locally

```bash
npm run dev                 # http://localhost:8787/mcp, Hyperdrive bound to step-06-dev as stockroom_app
```

1. Connect the MCP Inspector to `http://localhost:8787/mcp`, and sign up a test account with a
   made-up email.
2. Find its company ID with the query in `contracts/db-scripts.md` (use `--local`).
3. Copy the demo data into that company: `npm run db:seed -- <company id>`.
4. Call `list_orders` (then again with `next_cursor`), `get_sales_summary` with `group_by:
   "product"`, and `create_order` for customer 1 with one line. The new order comes first in
   `list_orders`.

## Test

```bash
npm test                    # a throwaway Postgres on 127.0.0.1:54330, in its own folder
npm run typecheck
```

**Expected**:
- Every test passes, including the copied sign-in, role and tool tests (SC-010).
- The global setup applies all ten migrations to a fresh database.
- The connector tests show `rolbypassrls = false`, and `permission denied` for create, alter, drop
  and truncate (SC-007).
- The data matrix finds nothing of company B's, as `stockroom_app` and as `matrix_writer` (SC-005).
- The query check finds every tool's answers equal with the rules on and off (FR-027).

## Plant the three bugs, one at a time

For each bug:
1. Make the change.
2. Run the named test files and copy the failing test names and lines into NOTES.md.
3. Undo the change, and run the same files again: green.

| Bug | Change | Expected to fail |
| --- | --- | --- |
| A write rule that allows anything | `WITH CHECK (true)` on `orders` in migration `0010`. The tests build a fresh database on every run, so they apply the changed file. Don't run `db:migrate` while it is planted | `test/data-matrix.test.ts` (adding a row for B, moving a row to B) |
| A query outside the helper | `list_orders` runs its query on a client of its own, without `forTenant` | `test/data-matrix.test.ts` (A no longer sees its own orders) |
| No company filter | `list_orders` without `o.org_id = $1` | `test/query-check.test.ts` only: the data matrix still passes |

No planted bug is committed (FR-028). `git diff` is empty after the third undo.

## Deploy on the `step-06` branch

Each line below runs only after the learner's yes.

```bash
npx wrangler d1 create learn-mcp-step-06-auth --location enam   # put the new database_id in wrangler.jsonc
npx wrangler d1 migrations apply learn-mcp-step-06-auth --remote
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put BETTER_AUTH_SECRET
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-06 --project-id <project id> --org-id <org id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env.live
npm run db:migrate:live     # on step-06: 4 applied (0007 to 0010), then 0 on a second run
npm run db:connector:live   # password for stockroom_app, then creates the Hyperdrive config: put its ID in wrangler.jsonc
npx wrangler hyperdrive get <id>   # caching disabled; the origin is the direct host, as stockroom_app
npx wrangler deploy --dry-run      # size check
npm run deploy              # https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp
```

Then sign up a test account on the live sign-in page, find its company ID (`--remote`), and run
`npm run db:seed:live -- <company id>`. The `step-06` branch also holds step 05's test company,
copied with the branch. Its rows stay under a company ID that no step 06 account has.

## Live checks

1. **claude.ai and ChatGPT** (SC-012): connect `https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp`
   with a test account, then:
   - page through at least two pages of `list_orders`
   - ask for a summary by product
   - record an order, and see it first in `list_orders`

   Take the screenshots for NOTES.md, with private details cropped.
2. **Through Hyperdrive** (SC-012, FR-033, research R17). Right after the calls, on `step-06` as
   the owner:

   ```sql
   SELECT usename, application_name, state, backend_start
   FROM pg_stat_activity
   WHERE application_name = 'Cloudflare Hyperdrive';
   ```

   Expect rows for `stockroom_app`, still open after the calls end. Then the learner opens the
   dashboard's **Hyperdrive**, `learn-mcp-step-06`, **Metrics**, for the query counts with the cache
   status `disabled`.
3. **Timings** (SC-009): `npx wrangler tail learn-mcp-step-06 --format json` during the calls. Note
   each call's time and where it ran, and compare the medians with step 05's NOTES.md. For the
   "after idle" check, wait until Neon shows the `step-06` compute suspended.
4. **Least privilege on the live branch** (SC-007), as the owner on `step-06`: `stockroom_app`
   has `rolbypassrls = false`, no `SECURITY DEFINER` function outside the system schemas can be run
   by it, no view without `security_invoker` and no materialized view can be read by it, and
   `stockroom_reader` has `rolcanlogin = false`.
5. **Nothing earlier broke** (SC-010): steps 01 to 05 still answer `initialize` and `tools/list`.
6. **No secrets** (SC-011): scan the step's tracked files for connection strings, passwords and
   keys. Only `.env.example` and `.dev.vars.example`, with placeholders, are committed.
