# Contract: Database Scripts of Step 05

All the scripts run from `step-05-relational-databases/`, in Node 26, which runs the TypeScript
files directly. Each script takes the owner's connection string from `DATABASE_OWNER_URL`, which
`node --env-file` loads:
- `.env` for the `dev` branch
- `.env.live` for the `step-05` branch

Both files are git-ignored. No script prints a connection string or a password. Any
`postgres://…@` text in an error is masked.

| npm script | Runs | Branch |
| --- | --- | --- |
| `db:migrate` | `node --env-file=.env scripts/migrate.ts` | `dev` |
| `db:migrate:live` | `node --env-file=.env.live scripts/migrate.ts` | `step-05` |
| `db:reader` | `node --env-file=.env scripts/reader-password.ts --dev-vars` | `dev` |
| `db:reader:live` | `node --env-file=.env.live scripts/reader-password.ts --secret` | `step-05` |
| `db:seed` | `node --env-file=.env scripts/seed.ts` | `dev` |
| `db:seed:live` | `node --env-file=.env.live scripts/seed.ts` | `step-05` |

## `scripts/migrate.ts`

- Applies `db/migrations/NNNN_name.sql` in number order, through `db/runner.ts`.
- Takes a session advisory lock, then creates `meta.schema_migrations` if it is missing.
- For each file:
  - **already recorded with the same checksum**: skipped
  - **recorded with a different checksum**: stop
  - **not recorded**: `BEGIN`, run the file, record it with its checksum, `COMMIT`
- **Output**: one line per file (`applied …` or `already applied …`), then a count.
- **Exit codes**:
  - `0` on success
  - `1` when a migration fails. It names the file and Postgres's message, and says the file left
    no change.
  - `1` when an applied file has changed. It names the file and runs nothing.
  - `1` when a number is repeated or `DATABASE_OWNER_URL` is missing.

## `scripts/reader-password.ts`

- Needs migration `0006`, which creates the role and its grants.
- Generates a new random password (32 bytes, base64url).
- Runs `ALTER ROLE stockroom_reader LOGIN PASSWORD '<escaped>'`.
- Builds the reader URL from the owner URL: user `stockroom_reader`, the same database, the
  pooled host, and `sslmode=verify-full` (TLS with the certificate and host name checked).
  pg treats `require` the same way today, but warns that pg 9 will check less for it.
- **`--dev-vars`**: replaces the `DATABASE_URL=` line in `.dev.vars`, or adds it.
- **`--secret`**: starts `npx wrangler secret put DATABASE_URL` and writes the URL to its input.
- **Output**: one line saying which one it did. It never shows the URL or the password.
- **Running it again** replaces the password, and the old one stops working.
- **Exit codes**: `0`, or `1` with a short reason (the role is missing, `wrangler` failed, or the
  setting is missing).

## `scripts/seed.ts <orgId>`

- Refuses an `orgId` that doesn't match `^[A-Za-z0-9_-]{1,64}$` (exit `1`).
- In one transaction:
  - If the company already has orders, it prints "`<orgId>` already has N orders, so nothing was
    copied" and exits `0`.
  - Otherwise it copies every `stockroom-demo` row, from both staging tables, the conflict log and
    the five business tables, into `<orgId>`, swapping only `org_id`.
- **Output**: the counts copied per table.
- **Finding your company's ID**: run this read-only query on step 05's sign-in database, with the
  test account's made-up email:

  ```bash
  npx wrangler d1 execute learn-mcp-step-05-auth --remote --command "SELECT o.id, o.name FROM organization o JOIN member m ON m.organizationId = o.id JOIN user u ON u.id = m.userId WHERE u.email = 'rep.a@example.com'"
  ```

  Use `--local` instead of `--remote` for `wrangler dev`.

## `scripts/generate-sample-data.ts`

- Writes `db/migrations/0001_staging_flat_sales.sql` from seeded random numbers, so the same file
  comes out every time.
- Refuses to overwrite the file if it exists, because a changed migration would stop the runner.
- Prints the counts and the planted problems.
- It has already been run once, and its output is committed.

## Getting the owner URLs, without printing them

```bash
P=<project id>   # from `npx neonctl@9.13.0 projects list --org-id <org> < /dev/null`
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string dev --project-id $P --role-name neondb_owner --database-name neondb < /dev/null)" > .env
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-05 --project-id $P --role-name neondb_owner --database-name neondb < /dev/null)" > .env.live
```

The learner can paste the same URLs from the Neon console instead: the branch's **Connect**
dialog, with pooling off.
