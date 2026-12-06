# Contract: Database Scripts of Step 06

All the scripts run from `step-06-neon-production/`, in Node 26, which runs the TypeScript files
directly. Each one takes the owner's connection string from `DATABASE_OWNER_URL`, which
`node --env-file` loads:
- `.env` for the `step-06-dev` branch
- `.env.live` for the `step-06` branch

Both files are git-ignored. The owner's URL is Neon's direct host (no `-pooler`), as in step 05,
because the migration runner holds a session lock. No script prints a connection string or a
password. Any `postgres://…@` text in an error is masked.

| npm script | Runs | Branch |
| --- | --- | --- |
| `db:migrate` | `node --env-file=.env scripts/migrate.ts` | `step-06-dev` |
| `db:migrate:live` | `node --env-file=.env.live scripts/migrate.ts` | `step-06` |
| `db:connector` | `node --env-file=.env scripts/connector-password.ts --local-env` | `step-06-dev` |
| `db:connector:live` | `node --env-file=.env.live scripts/connector-password.ts --hyperdrive` | `step-06` |
| `db:seed` | `node --env-file=.env scripts/seed.ts` | `step-06-dev` |
| `db:seed:live` | `node --env-file=.env.live scripts/seed.ts` | `step-06` |

Step 05's `db:reader` and `db:reader:live`, and `scripts/reader-password.ts`, are removed.

## `scripts/migrate.ts`

Step 05's runner, unchanged (`db/runner.ts`). On `step-06`, which was made from `step-05`, files
`0001` to `0006` are already recorded with the same checksums, so only `0007` to `0010` apply. A
second run applies none (SC-013).

## `scripts/connector-password.ts`

- Needs migration `0007`, which makes `stockroom_app` and its grants.
- Makes a new random password: 32 bytes, base64url.
- Runs `ALTER ROLE stockroom_app LOGIN PASSWORD '<escaped>'` and commits. Neon refuses pre-hashed
  passwords, so the password travels to Neon as text over TLS, as in step 05.
- **`--local-env`** (dev): builds the local connection string from the owner's URL:
  - user `stockroom_app`, the same database
  - Neon's pooled host (`-pooler`), because without Hyperdrive each local call opens a connection
  - `sslmode=require`, as Hyperdrive's local-development docs give it

  It then replaces the `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=` line in `.env`,
  or adds it. `db:connector` loads the owner's URL from the same `.env`, so both lines always name
  the same branch.
- **`--hyperdrive`** (live): reads the Hyperdrive ID from `wrangler.jsonc`.
  - **No ID yet**: runs `wrangler hyperdrive create learn-mcp-step-06` with the origin given as
    separate flags (`--origin-host` with the direct host, `--origin-port 5432`, `--database`,
    `--origin-user stockroom_app`, `--origin-password`) and `--caching-disabled`. It prints the new
    ID, to go into `wrangler.jsonc`.
  - **An ID**: runs `wrangler hyperdrive update <id> --origin-password <new> --caching-disabled`.
  - Wrangler is started with Node on its own script, without a shell. Its output is captured, not
    shown. On success the script prints the configuration's ID and "caching disabled". On failure
    it prints Wrangler's error with the password and any connection string masked.
- **Output**: one line saying what it did. It never shows the password or a connection string.
- **Running it again** replaces the password, and the old one stops working.
- **Order and its risk**: the password changes before Hyperdrive is told, because Hyperdrive tests
  the login before saving. If the Hyperdrive step then fails, the live server can't reach Neon until
  the script runs again. The script says so in its error.
- **Exit codes**: `0`, or `1` with a short reason: the role is missing, `DATABASE_OWNER_URL` is
  missing or pooled, or Wrangler failed.

## `scripts/seed.ts <orgId>` and `db/seed.ts`

- Refuses an `orgId` that doesn't match `^[A-Za-z0-9_-]{1,64}$` (exit `1`), as in step 05.
- In one transaction:
  1. `setCompany(orgId)`. If the company already has orders, print "`<orgId>` already has N
     orders, so nothing was copied" and exit `0`.
  2. `setCompany(demo)`, then copy the demo company's rows of the eight tables into temporary
     tables (`ON COMMIT DROP`). Temporary tables have no rules.
  3. `setCompany(orgId)`, then insert from the temporary tables in foreign-key order, with
     `org_id` set to `orgId`.

  Changed while building (T060): the check on existing orders comes first, as in tasks.md, so a
  company that already has orders costs no copying.
- `setCompany` is `db/tenant.ts`'s helper, the only place `set_config('app.tenant_id', $1, true)` is
  written (FR-024).
- **Output**: the counts copied per table. They match step 05's, 8 of 8 (SC-013).
- `test/seed.test.ts` runs it as `matrix_writer`, which is held to the rules, so the tests prove it
  works with the rules forced, not only as Neon's owner, which bypasses them (research R5, R19).

## `scripts/generate-sample-data.ts`

Copied unchanged. Migration `0001` already exists, so it refuses to run.

## The owner URLs and the company ID, without printing them

```bash
P=<project id>   # the learn-mcp project, from `npx -y neonctl@9.13.0 projects list --org-id $O < /dev/null`
O=<org id>       # from `npx -y neonctl@9.13.0 orgs list < /dev/null`
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-06-dev --project-id $P --org-id $O --role-name neondb_owner --database-name neondb < /dev/null)" > .env
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-06 --project-id $P --org-id $O --role-name neondb_owner --database-name neondb < /dev/null)" > .env.live
```

The learner can paste the same URLs from the Neon console instead: the branch's **Connect**
dialog, with pooling off.

To find a company's ID, run this read-only query on step 06's sign-in database, with the test
account's made-up email:

```bash
npx wrangler d1 execute learn-mcp-step-06-auth --remote --command "SELECT o.id, o.name FROM organization o JOIN member m ON m.organizationId = o.id JOIN user u ON u.id = m.userId WHERE u.email = '<test email>'"
```

Use `--local` instead of `--remote` for `wrangler dev`.
