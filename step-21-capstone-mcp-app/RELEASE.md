# Release checklist

How a change reaches the shop, and how to undo it. Follow it for every release. Stockroom Inventory runs in two
environments, named in [environments.ts](environments.ts), that share nothing:

| | Staging | Production |
| --- | --- | --- |
| Worker | `learn-mcp-step-21-staging` | `learn-mcp-step-21` |
| `/mcp` | https://learn-mcp-step-21-staging.yaseen-fde4.workers.dev/mcp | https://learn-mcp-step-21.yaseen-fde4.workers.dev/mcp |
| Sign-in database (D1) | `learn-mcp-step-21-staging-auth` | `learn-mcp-step-21-auth` |
| Neon branch of `stockroom-inventory` | `staging` | `production` |
| Hyperdrive, queue and its dead-letter queue, secrets | its own | its own |

The local `dev` branch is a third Neon branch, for `npm run dev`. CI
([.github/workflows/step-21-release.yml](../.github/workflows/step-21-release.yml)) tests and builds every push; a
push to main then goes to staging, is checked there, and reaches production after a person approves it.

## One-time setup

- [x] **Resources** (Claude ran these): the Neon project `stockroom-inventory` with its branches `production`,
      `staging` and `dev` and their migrations (`npm run db:migrate:<mode>`); each environment's D1 database, made
      with `--primary-location-hint enam` ("Where it runs" below), and its migrations (`npm run db:auth:<mode>`); the
      four queues, `cf queues create --queue-name learn-mcp-step-21-imports` and the same for `-imports-dlq` and the
      staging pair (the names come from `src/shared/resource-names.ts`, and the deploy doesn't make them).
- [x] **By the learner, in their own terminal**, because each holds a password or a secret: `npm run
      db:connector:<mode>` (the Hyperdrive configuration, with a new password for `stockroom_app`; its ID goes into
      `environments.ts`), then `npm run secrets:<mode>` (the first deploy, with the environment's own secrets).
- [x] **The sample shops and their people** (Claude ran these): `npm run people:<mode>` (three made-up people in the
      git-ignored `live-accounts.<mode>.json`), `npm run db:samples:<mode>`, then `npm run isolation:<mode>`.
- [ ] **For CI, by the learner on github.com**, once:
  1. A Cloudflare API token for this step's account only: the "Edit Cloudflare Workers" template, plus D1 Edit,
     Queues Edit and Hyperdrive Read. Keep it nowhere but GitHub.
  2. Repository secrets (Settings, Secrets and variables, Actions): `STEP_21_CLOUDFLARE_API_TOKEN`,
     `STEP_21_CLOUDFLARE_ACCOUNT_ID`, and `STEP_21_LIVE_ACCOUNTS_STAGING`, the content of
     `live-accounts.staging.json`. The names start with the step, because step 18's workflow deploys to another
     account. `ANTHROPIC_API_KEY` too, if there is a Claude Console account for the eval gate.
  3. Environments (Settings, Environments): `staging`, and `production` with **Required reviewers** set to the
     person who approves releases. The workflow refuses to go on when production has no reviewer.
  4. Last, the repository variable `STEP_21_DEPLOYS` = `on`. Until then a push is tested and built, and nothing is
     deployed.

## 1. Prepare the release

- [ ] **Version.** Raise it in `package.json` (and the lockfile's two places) and `src/version.ts` together
      (`test/build/version.test.ts` fails when they differ): a patch for a fix, a minor for a new tool or option, a
      major for a renamed or removed tool or a changed input.
- [ ] **Changelog.** Add the version's entry at the top of [CHANGELOG.md](CHANGELOG.md): what changes for a person
      using a client, and any migration.
- [ ] **Migrations that keep the old version working.** Add a column or table first and stop using the old one in a
      later release (expand, then contract). The previous version must still run on the new schema, or a rollback
      breaks.
- [ ] **New Neon migrations**, from this computer, because the owner's address stays off CI:
      `npm run db:migrate:staging` now, and `npm run db:migrate:production` just before approving production (they
      keep the running version working, so applying them first is safe).
- [ ] **Locally:** `npm run check:architecture` and `npm run typecheck`, and the tests that the change touches.

## 2. Staging, by CI

Push to main. The workflow runs the architecture check, the typecheck and every test, builds both environments once,
and keeps the builds. Then, on its own:

- [ ] **deploy-staging** applies new sign-in migrations to staging's D1 and deploys the staging build, tagged
      `v<version>`.
- [ ] **staging-checks** checks that production has a reviewer, that staging answers with the new version on every
      request (`npm run version:staging`), runs the live cross-tenant checks (`npm run isolation:staging`), and sends
      the 25 prompts as a gate (`npm run evals -- --gate`: at least 23 of 25 must pass). Without a Claude API key the
      gate doesn't run, and the run's summary says so: then section 3's manual pass is the gate.

Without CI, the same by hand: `npm run deploy:staging -- "<what it changes>"`, `npm run version:staging`,
`npm run isolation:staging`, and `npm run evals -- --gate` when there is a key.

## 3. Approve production

The **deploy-production** job waits on github.com (Actions, the run, **Review deployments**). Before approving:

- [ ] The staging checks are green.
- [ ] **The answers are right:** `npm run oracle:staging`, from this computer, because it first puts the sample companies
      back, which needs the owner's address. Every case of `verification/oracle.md` must come out as it should. After a
      mismatch the learner decides which side is wrong before anything changes, and an answer changes only when the
      learner has worked it out again.
- [ ] **The screens are right, in a browser.** An agent drives a real browser (Playwright, in claude.ai connected to
      staging's `/mcp`) as the made-up people, asks the oracle's questions that show a screen, and keeps what each screen
      showed, any console error and a picture in `verification/browser/`. The learner signs in: the agent types no
      password.
- [ ] **The evidence:** `VERIFICATION.md` is updated for the commit being released. Production waits while one of these
      checks is open.
- [ ] **Without the eval gate**, the manual pass on staging: in claude.ai, connected to staging's `/mcp` as its
      made-up manager, the prompts of [evals/prompts.json](evals/prompts.json) that the change touches, and at least
      M02 (the dashboard), S06 (the reorder form), S09 (an order card) and S11 (the injected note). Note each result.
- [ ] `npm run db:migrate:production` if the release has a new Neon migration.

Then approve. The job applies new sign-in migrations to production's D1 and deploys the production build, the same
build that staging was checked with.

Without CI: `npm run deploy:production -- "<what it changes>"`. For a risky change, gradually:

1. `npm run deploy:production -- --gradual "<what it changes>"` uploads the version with no traffic.
2. `npm run versions:production` lists the versions; note the new one's ID and the current one's.
3. `npm run rollout:production -- <new ID>=10 <current ID>=90`, then watch for 15 minutes (section 5).
4. `npm run rollout:production -- <new ID>=100`.

## 4. Check production

- [ ] `npm run version:production`: every answer has the new version.
- [ ] `npm run isolation:production`: every cross-tenant check passes.
- [ ] In ChatGPT, **Refresh** the server's tools when a tool or its input changed; claude.ai reads the new list in the
      next conversation.
- [ ] Note the release, the date and the checks in NOTES.md.

## 5. Watch

For an hour after a release, and at each rollout step. [OBSERVABILITY.md](OBSERVABILITY.md) has the fields and queries.

- [ ] **Live:** `npx cf observability tail --worker learn-mcp-step-21` while someone uses the server.
- [ ] **Errors:** `tool.audit` lines whose `outcome` is `failed`, compared with the day before, and any `tool_error`,
      `db_error` or `audit.write_failed`.
- [ ] **Sign-in:** 401 and 403 answers on `/mcp`, and `insufficient_scope`: a rise means tokens or scopes broke.
- [ ] **Speed:** the `ms` of `tool.audit`, and the traces' `neon.transaction` spans, against the last release.
- [ ] **Imports:** `import.piece.failed` and `import.piece.gave_up` lines, and the dead-letter queue's backlog.
- [ ] **Confirmations and limits:** `confirmation.refused` and `limits.unreachable` lines.
- [ ] **Cloudflare's own limit:** requests stopped as `exceededCpu` in the Worker's metrics. On the free plan a busy
      hour causes them (OBSERVABILITY.md, "Common failures").

## 6. Roll back

One command puts the previous version back on all of production's traffic:

```text
npm run rollout:production -- <previous version ID>=100
```

- [ ] Take the ID from `npm run versions:production`: the version tagged with the last good release.
- [ ] Check with `npm run version:production`, then watch as in section 5.
- [ ] A rollback changes code only. Data, secrets and migrations stay as they are, so it is safe only because every
      migration kept the old version working (section 1). Cloudflare refuses a rollback to a version whose queue no
      longer exists.
- [ ] Note the rollback, its reason and the version IDs in CHANGELOG.md and NOTES.md, fix the cause, and release
      again as a new version.

## Where it runs

Everything one request needs is in the eastern US: the Neon project (AWS `us-east-1`), each D1 sign-in database
(location hint `enam`) and, through `region` in [environments.ts](environments.ts), the Worker. Left alone, a Worker
runs next to the caller and D1 puts a new database next to whoever creates it. Both are wrong here: one connection
from Claude or ChatGPT makes some 25 calls to the sign-in database, one after the other, so the distance counts 25
times, and Claude gives up after 10 seconds.

- **Check it:** the answer's `cf-placement` header names the data center that handled the request, and a trace's D1
  spans name the database's.
- **Only requests move.** The import queue's consumer runs where Cloudflare starts it.
- **A database can't be moved.** The way is a new one with the right hint, its migrations, a copy of the rows, and a
  release with its ID.

## Custom domain

There is none yet, so both environments are on workers.dev. With a domain on this Cloudflare account, add
`domains: ["mcp.<the domain>"]` to the production Worker in `cloudflare.config.ts`, set its `betterAuthUrl` in
`environments.ts` to `https://mcp.<the domain>`, release, and connect every client again: the sign-in issuer changes
with the address.
