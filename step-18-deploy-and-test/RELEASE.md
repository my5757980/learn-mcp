# Release checklist

How a change reaches production, and how to undo it. Follow it for every release, including this
step's own. The environments are in [environments.ts](environments.ts) (staging:
`learn-mcp-step-18-staging`, production: `learn-mcp-step-18`), and the pipeline is
[.github/workflows/step-18-release.yml](../.github/workflows/step-18-release.yml).

## One-time setup

The learner does these by hand, because each one holds a secret or needs a browser:

- [ ] **Cloudflare API token for CI.** In the Cloudflare dashboard: **My Profile**, **API Tokens**,
      **Create Token**, the **Edit Cloudflare Workers** template, then add **D1: Edit** and
      **Queues: Edit**, and limit **Account Resources** to this bootcamp account only.
- [ ] **GitHub secrets.** In the fork on github.com: **Settings**, **Secrets and variables**,
      **Actions**, **New repository secret**, for each of:
      `CLOUDFLARE_API_TOKEN` (the token), `CLOUDFLARE_ACCOUNT_ID` (the account's ID),
      `LIVE_ACCOUNTS_STAGING` (the whole of `live-accounts.staging.json`), and `ANTHROPIC_API_KEY`
      (a Claude Console key, billed apart from claude.ai) when there are API credits.
- [ ] **The manual approval.** **Settings**, **Environments**, **New environment** named
      `production`, then **Required reviewers**: yourself. Without it, production would deploy as soon
      as the staging checks pass.
- [ ] **The switch, last.** The same page as the secrets, the **Variables** tab: `STEP_18_DEPLOYS` = `on`.
      Until then CI tests and builds every push and deploys nothing, so a red run always means a problem.
- **Status on 21 December 2026: not set up, on purpose.** There is no Claude API key (no API credits), so the
  eval gate fails closed and CI could never take a release to production, and these settings aren't in step 18's
  submission checklist. Claude Code recommended leaving them out, and the learner follows its recommendations
  unless they say otherwise. Step 18 releases from this computer by the manual path in section 2.
- [ ] **Per environment, once** (Claude runs the first three, the learner the last two in their own
      terminal): the D1 auth migrations (`npm run db:auth:<mode>`), the Neon migrations
      (`npm run db:migrate:all:<mode>`), seed data and embeddings, then
      `npm run db:connector:<mode>` (the Hyperdrive configurations) and `npm run secrets:<mode>` (the
      first deploy, with this environment's own secrets).

## 1. Prepare the release

- [ ] **Version.** Raise the version in `package.json` and `src/version.ts` together
      (`test/build/version.test.ts` fails when they differ): a patch for a fix, a minor for a new tool
      or option, a major for a renamed or removed tool or a changed schema.
- [ ] **Changelog.** Add the version's entry at the top of [CHANGELOG.md](CHANGELOG.md): what changes
      for a person using a client, and any migration.
- [ ] **Migrations that keep the old version working.** Add a column or table first and stop using the
      old one in a later release (expand, then contract). The previous version must still run on the
      new schema, or a rollback breaks.
- [ ] **Locally:** `npm run typecheck`, `npm run check:architecture`, and the tests in batches.

## 2. Staging

- [ ] Run new Neon migrations on staging: `npm run db:migrate:all:staging`.
- [ ] Push to `main`. CI runs the tests, builds staging and production once, applies new D1 migrations
      and deploys the staging build.
- [ ] **The gate**, in CI's `staging-checks`: the cross-tenant checks (`npm run isolation:staging`), the
      business answers (`npm run oracle:staging`) and the eval gate (`npm run evals -- --gate`), which
      blocks the release below 28 of 30
      ([evals/tool-choice-baseline.json](evals/tool-choice-baseline.json)).
- [ ] **The business answers.** Every case of [verification/oracle.md](verification/oracle.md) must come out
      as it should: the tools' structured results against the answers that the learner worked out from the seed
      rows, without the server. After a mismatch, the learner decides which side is wrong before anything
      changes, and an answer changes only when the learner has worked it out again.
- [ ] **The running app, in a browser.** An agent drives a real browser (Playwright, in claude.ai connected to
      staging) as the made-up people, asks the oracle's questions that show a widget, and keeps what each
      widget showed, any console error and a screenshot in `verification/browser/`. The learner signs in: the
      agent types no password.
- [ ] **The evidence and the review.** Update [VERIFICATION.md](VERIFICATION.md) for the commit being released,
      then review the release against [REVIEW.md](REVIEW.md). Production waits while a blocking finding, or one
      of these checks, is open.
- [ ] **Manual path, when there is no `ANTHROPIC_API_KEY`:** the gate fails closed and production
      can't be approved in CI. Then run `npm run isolation:staging` here, run [TEST-PLAN.md](TEST-PLAN.md)
      on staging in claude.ai and ChatGPT, and continue only if every isolation check passes and the
      manual pass is at least 28 of 30. Record both in NOTES.md.

## 3. Production

- [ ] Run new Neon migrations on production: `npm run db:migrate:all:production`.
- [ ] **All at once:** approve the `deploy-production` job (the run's page, **Review deployments**,
      `production`, **Approve and deploy**). Manual path: `npm run deploy:production -- "<message>"`
      from the same commit.
- [ ] **Or gradually**, for a risky change:
      1. `npm run deploy:production -- --gradual "<message>"` uploads the version with no traffic.
      2. `npm run versions:production` lists the versions; note the new one's ID and the current one's.
      3. `npm run rollout:production -- <new ID>=10 <current ID>=90`, then watch for 15 minutes (section 4).
      4. `npm run rollout:production -- <new ID>=50 <current ID>=50`, watch again, then `<new ID>=100`.

      Each Durable Object (a person's draft and call limit) runs one version at a time, so a split
      moves whole people, not single requests. A version that adds, renames or deletes a Durable
      Object class or a Workflow can't be uploaded without deploying: deploy that one whole, on its own.
- [ ] `npm run version:production` shows which version answers, and how often.
- [ ] In ChatGPT, **Refresh** the server's tools when a tool or its schema changed; claude.ai reads
      the new list on the next conversation.

## 4. Watch

For an hour after the release, and at each rollout step. [OBSERVABILITY.md](OBSERVABILITY.md) has
the fields and queries.

- [ ] **Live:** `cf observability tail --worker learn-mcp-step-18` while someone uses the server.
- [ ] **Errors:** `tool.audit` lines whose `outcome` isn't `ok`, compared with the day before, and any
      `tool_error`, `db_error`, `tenant_setup_error` or `audit.write_failed`.
- [ ] **Sign-in:** 401 and 403 answers on `/mcp`, and `insufficient_scope`: a rise means tokens or
      scopes broke.
- [ ] **Speed:** the `ms` of `tool.audit` and the traces' `neon.transaction` spans, against the last
      release.
- [ ] **Background work:** `import.dead.*` and `event.delivery_failed` lines (the dead-letter queues),
      and `report.step.error` with the Workflow's instances in the dashboard.
- [ ] **Isolation:** `confirmation.refused` lines, and `npm run isolation:production` once.

## 5. Roll back

One command puts the previous version back on all traffic:

```text
npm run rollout:production -- <previous version ID>=100
```

- [ ] Take the ID from `npm run versions:production` (the version tagged with the last good release).
- [ ] Check with `npm run version:production`, then watch as in section 4.
- [ ] A rollback changes code only. Data, secrets and migrations stay as they are, so it is safe only
      because every migration kept the old version working (section 1). Cloudflare refuses a rollback
      to a version from before a Durable Object class change, or one whose KV namespace or queue no
      longer exists.
- [ ] Note the rollback, its reason and the version IDs in CHANGELOG.md and NOTES.md, fix the cause,
      and release again as a new version.

## Custom domain

There is none yet, so production is on workers.dev. With a domain on this Cloudflare account, add
`domains: ["mcp.<your-domain>"]` to the production Worker in `cloudflare.config.ts`, set its
`betterAuthUrl` in `environments.ts` to `https://mcp.<your-domain>`, release, and reconnect every
client: the sign-in issuer changes with the URL.
