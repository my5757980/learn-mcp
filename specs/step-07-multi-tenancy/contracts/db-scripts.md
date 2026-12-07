# Contract: Database Scripts of Step 07

Step 06's scripts carry over (see [step 06's contract](../../step-06-neon-production/contracts/db-scripts.md)).
They still run on the learner's computer only, with owner connection strings from git-ignored files.
The Worker never sees those strings. This step adds the second tenant database to them.

## The env files (git-ignored; `.env.example` is committed with empty values)

| Variable | `.env` (development) | `.env.live` (live) |
| --- | --- | --- |
| `DATABASE_OWNER_URL` | owner, `neondb` on `step-07-dev` | owner, `neondb` on `step-07` |
| `SAFFRON_DATABASE_OWNER_URL` | owner, `tenant_saffron` on `step-07-dev` | owner, `tenant_saffron` on `step-07` |
| `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | `stockroom_app`, `neondb` on `step-07-dev`, for `npm run dev` | not used |
| `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON` | `stockroom_app`, `tenant_saffron` on `step-07-dev`, for `npm run dev` | not used |

- Each owner string is written into the file inside `$(…)`, so it is never printed.
- The two `CLOUDFLARE_…` lines are written by `db:connector`, never typed.

## `npm run db:migrate:all` and `db:migrate:all:live` (new)

- **Does**: applies `db/migrations/` with step 06's runner to every tenant database, the shared one
  first, then `tenant_saffron`.
- **Prints**: one line per database, with the migrations applied and the ones already there.
- **Stops**: at the first failure, naming the database and the migration. Each migration runs in its
  own transaction, so nothing is half applied, and the next run carries on there.
- **Exit**: 0 when every database is at the same migration list; 1 otherwise.
- `db:migrate` and `db:migrate:live` (shared only) stay, for step 06's habits.

## `npm run db:connector` and `db:connector:live` (changed)

- **Does**: gives `stockroom_app` a new random password on the branch, as in step 06. The role
  belongs to the branch, so one password serves both databases.
- `--local-env` (development) writes both `CLOUDFLARE_…` lines into `.env`.
- `--hyperdrive` (live) updates both Hyperdrive configurations, `learn-mcp-step-07` and
  `learn-mcp-step-07-saffron`, each with its own database and caching off.
  - If one update fails, it says which, and the password change is already committed, so it can be
    re-run safely (step 06's known limit, now for two configurations).
- **Never prints** the password.

## `npm run db:seed` and `db:seed:live` (unchanged)

Copies step 06's demo data into the shared-tier demo companies of the shared database.

## `npm run db:tenant:saffron` and `db:tenant:saffron:live` (new)

Sets up the dedicated company, in this order, and stops at the first failure:
1. **D1**: makes the organization `saffron-retail` ("Saffron Retail Group"), with the given person as
   its admin. The person is found by email. They must have signed up first, with a made-up address.
   The email is checked against an email pattern before any SQL runs. The D1 work goes through
   `wrangler d1 execute` (`--local` or `--remote`).
2. **The shared database**: inserts its `tenants` row (`dedicated`, `HYPERDRIVE_SAFFRON`), if it
   isn't there yet.
3. **`tenant_saffron`**: copies the demo data into the company, with step 06's seed code, pointed at
   `SAFFRON_DATABASE_OWNER_URL`. The migrations loaded the demo company's rows there too, so the
   script then deletes them with `removeDemoCompany` (research R24), leaving only Saffron's rows.

- **Input**: `--admin-email <made-up address>`.
- **Prints**: the counts copied per table, never a connection string.
- **Re-run**: each part checks first and skips what is already there, so a second run changes
  nothing.

## The test setup (`test/global-setup.ts`, changed)

- Makes `stockroom_test` and `stockroom_test_saffron` on the local test server, and migrates both
  with the same runner.
- The test roles stay step 06's: `stockroom_owner`, `matrix_writer` and `stockroom_app`.
