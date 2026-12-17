# Release checklist

How a change reaches production, and how to undo it. Follow it for every release, including this
step's own. The environment is in [environments.ts](environments.ts): production only
(`learn-mcp-step-20`), on a Cloudflare account of its own, because the account of steps 16 to 19
holds all 10 of its Hyperdrive configurations (step 18 keeps its staging). CI
([.github/workflows/step-20-tests.yml](../.github/workflows/step-20-tests.yml)) runs the tests, the
architecture check and the production build on every push; the deploys below are run from this
computer.

## One-time setup

- [ ] **Resources** (Claude runs these): the D1 sign-in database, made with
      `--primary-location-hint enam` ("Where it runs" below), and the KV namespace (their IDs go into
      `environments.ts`), the D1 auth migrations (`npm run db:auth:production`), the Neon branch
      `step-20` from `step-19` and its migrations (`npm run db:migrate:all:production`), the
      embeddings, and the made-up people (`npm run people:production`).
- [ ] **The four queues**, before the first deploy (Claude runs these). The deploy doesn't create
      them, and it fails while one is missing:
      `cf queues create --queue-name learn-mcp-step-20-order-imports`, then the same for
      `learn-mcp-step-20-order-imports-dlq`, `learn-mcp-step-20-events` and
      `learn-mcp-step-20-events-dlq` (the names come from `src/shared/resource-names.ts`).
- [ ] **By the learner, in their own terminal**, because each holds a password or a secret:
      `npm run db:connector:production` (the two Hyperdrive configurations) and
      `npm run secrets:production` (the first deploy, with this environment's own secrets).
- [ ] **Payments**, after the first deploy, also in the learner's own terminal:
      `npm run stripe:setup:production` asks for a Stripe **test** key, or makes a test account, and does
      the rest ([BILLING.md](BILLING.md), "Setting up Stripe"). Until then the server counts and limits
      usage, and says that payments aren't set up.

## 1. Prepare the release

- [ ] **Version.** Raise the version in `package.json` and `src/version.ts` together
      (`test/build/version.test.ts` fails when they differ): a patch for a fix, a minor for a new tool
      or option, a major for a renamed or removed tool or a changed schema.
- [ ] **Changelog.** Add the version's entry at the top of [CHANGELOG.md](CHANGELOG.md): what changes
      for a person using a client, and any migration.
- [ ] **Migrations that keep the old version working.** Add a column or table first and stop using the
      old one in a later release (expand, then contract). The previous version must still run on the
      new schema, or a rollback breaks.
- [ ] **Locally:** `npm run typecheck`, `npm run check:architecture`, and the tests in batches. Push,
      and check that CI passes on the same commit.

## 2. Production

- [ ] Run new Neon migrations: `npm run db:migrate:all:production`.
- [ ] **All at once**, for a small change: `npm run deploy:production -- "<message>"`.
- [ ] **Or gradually**, for a risky change (with no staging, the first 10% is where a release meets
      real use):
      1. `npm run deploy:production -- --gradual "<message>"` uploads the version with no traffic.
      2. `npm run versions:production` lists the versions; note the new one's ID and the current one's.
      3. `npm run rollout:production -- <new ID>=10 <current ID>=90`, then watch for 15 minutes (section 3).
      4. `npm run rollout:production -- <new ID>=50 <current ID>=50`, watch again, then `<new ID>=100`.

      Each Durable Object (a person's draft and call limit) runs one version at a time, so a split
      moves whole people, not single requests. A version that adds, renames or deletes a Durable
      Object class or a Workflow can't be uploaded without deploying: deploy that one whole, on its own.
- [ ] `npm run version:production` shows which version answers, and how often.
- [ ] **The checks:** `npm run isolation:production` (every cross-tenant check must pass; it uses about
      26 credits of one test company's month and 14 of the other's), then
      [TEST-PLAN.md](TEST-PLAN.md) in claude.ai and ChatGPT. Record both in NOTES.md.
- [ ] In ChatGPT, **Refresh** the server's tools when a tool or its schema changed; claude.ai reads
      the new list on the next conversation.

## 3. Watch

For an hour after the release, and at each rollout step. [OBSERVABILITY.md](OBSERVABILITY.md) has
the fields and queries.

- [ ] **Live:** `cf observability tail --worker learn-mcp-step-20` while someone uses the server.
- [ ] **Errors:** `tool.audit` lines whose `outcome` isn't `ok`, compared with the day before, and any
      `tool_error`, `db_error`, `tenant_setup_error` or `audit.write_failed`.
- [ ] **Sign-in:** 401 and 403 answers on `/mcp`, and `insufficient_scope`: a rise means tokens or
      scopes broke.
- [ ] **Speed:** the `ms` of `tool.audit` and the traces' `neon.transaction` spans, against the last
      release.
- [ ] **Background work:** `import.dead.*` and `event.delivery_failed` lines (the dead-letter queues),
      and `report.step.error` with the Workflow's instances in the dashboard.
- [ ] **Isolation:** `confirmation.refused` lines, and `npm run isolation:production` once.
- [ ] **Payments and limits:** `stripe.webhook` lines whose `outcome` is `failed` or `not_signed`,
      `checkout.failed`, `stripe.second_subscription`, and `usage.unreachable`, which means calls are being
      refused. `limit_reached` is normal: a company used its month.

## 4. Roll back

One command puts the previous version back on all traffic:

```text
npm run rollout:production -- <previous version ID>=100
```

- [ ] Take the ID from `npm run versions:production` (the version tagged with the last good release).
- [ ] Check with `npm run version:production`, then watch as in section 3.
- [ ] A rollback changes code only. Data, secrets and migrations stay as they are, so it is safe only
      because every migration kept the old version working (section 1). Cloudflare refuses a rollback
      to a version from before a Durable Object class change, or one whose KV namespace or queue no
      longer exists.
- [ ] Note the rollback, its reason and the version IDs in CHANGELOG.md and NOTES.md, fix the cause,
      and release again as a new version.

## Where it runs

Everything that one request needs is in the eastern US: Neon's project (AWS `us-east-1`), the D1 sign-in
database (location hint `enam`) and, through `region` in [environments.ts](environments.ts), the Worker.
Left alone, a Worker runs next to the caller, and D1 puts a new database next to whoever creates it. Both
are wrong here: one connection from Claude or ChatGPT makes some 25 calls to the sign-in database, one
after the other, so the distance counts 25 times. The first database was in Singapore, and connecting
from Claude took 4 to 10 seconds. Claude gives up at 10.

- **Check it:** the answer's `cf-placement` header names the data center that handled the request, and a
  trace's `d1_all` spans name the database's (`served_by_region`).
- **Only requests move.** The queues, the Workflow and the hourly job run where Cloudflare starts them.
- **A database can't be moved.** The way is a new one with the right hint, its migrations, a copy of the
  rows, and a release with its ID. If Neon's project ever moves, change `region` with it.

## Custom domain

There is none yet, so production is on workers.dev. With a domain on this Cloudflare account, add
`domains: ["mcp.<your-domain>"]` to the production Worker in `cloudflare.config.ts`, set its
`betterAuthUrl` in `environments.ts` to `https://mcp.<your-domain>`, release, and reconnect every
client: the sign-in issuer changes with the URL.
