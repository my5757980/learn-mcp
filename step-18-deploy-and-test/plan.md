# The production plan

How the sales server runs for paying customers: which environments there are, how a change reaches them, and
what has to be true before it does. A release is reviewed against this plan ([REVIEW.md](REVIEW.md)), and
work that has to leave it changes this file first, with the learner's approval.

**Where it comes from.** At the start of the step, on 13 December 2026, the learner decided that Claude Code
may create the live resources and deploy ("Haan, sab karo", yes, do all of it), and that production stays on
workers.dev. Claude Code wrote the plan on that day, in
[specs/step-18-deploy-and-test/plan.md](../specs/step-18-deploy-and-test/plan.md). On 20 December the bootcamp
asked for a `plan.md` beside the code and added the verification gate, so the plan is here too, with section 6.

## 1. Three environments that share nothing

They are modes of one [cloudflare.config.ts](cloudflare.config.ts), a `switch` on the mode, and everything
that differs between them is in one table, [environments.ts](environments.ts). An unknown mode stops the build,
so a typo can't deploy somewhere unexpected.

| | Development (this computer) | Staging | Production |
| --- | --- | --- | --- |
| Worker | `cf dev` | `learn-mcp-step-18-staging` | `learn-mcp-step-18` |
| Sign-in database (D1) | local | `learn-mcp-step-18-staging-auth` | `learn-mcp-step-18-auth` |
| Settings cache (KV) | local | `learn-mcp-step-18-staging-cache` | `learn-mcp-step-18-cache` |
| Queues: imports and events, each with a dead-letter queue | local | `learn-mcp-step-18-staging-*` | `learn-mcp-step-18-*` |
| Workflow | local | `learn-mcp-step-18-staging-sales-report` | `learn-mcp-step-18-sales-report` |
| Durable Object: each person's draft and call limit | local | its own Worker's | its own Worker's |
| Neon branch of `learn-mcp-2` | `step-18-dev` | `step-18-staging` | `step-18` |
| Hyperdrive: the shared and the dedicated database, caching off | local addresses in `.env` | two of its own | two of its own |
| Secrets | `.dev.vars` | two of its own | two of its own |
| Call limit's namespace | `3018` | `2018` | `1018` |

The Durable Object, the queues and the Workflow are bound in every mode. Their names reach the code through
the configuration, so staging's code can never address production's queue.
`test/build/environments.test.ts` fails when a name or an ID repeats.

## 2. Secrets

- `BETTER_AUTH_SECRET` and `CONFIRM_STATE_KEY` are new random values for each environment.
  `npm run secrets:<mode>` makes them and hands them to `cf workers secrets update`; nothing prints them.
- `npm run db:connector:<mode>` gives the branch's connector role a new password and puts it only into that
  environment's Hyperdrive configurations.
- The learner runs both in their own terminal, so no value reaches a chat or an agent.
- Only placeholder files such as `.dev.vars.example` are committed.

## 3. From a commit to production

[.github/workflows/step-18-release.yml](../.github/workflows/step-18-release.yml):

1. **Every push:** the architecture check, the typecheck and both test suites, the cross-tenant suite included.
2. **Build once:** one `cf build` for staging and one for production from the same commit, kept as artifacts,
   so what was tested is what is deployed.
3. **Main only:** staging gets its build with `cf deploy --prebuilt`.
4. **Checks on staging:** the cross-tenant checks, the comparison with the business oracle and the eval gate. A
   check that can't run, because a secret is missing, fails, so the release stays blocked.
5. **A person approves** the `production` environment on github.com, and production gets its build.

Neon migrations stay off CI, because they need the owner's connection string: the learner's computer runs them.

## 4. Releases and rollback

- `package.json`'s version is the release number and what `serverInfo` reports. Each deployed version is tagged
  `v<version>`, and [CHANGELOG.md](CHANGELOG.md) says what changes for a person using a client.
- A risky change goes out to a share of the traffic first (`npm run rollout:production`).
- One command puts the previous version back. It moves code only, so every migration must keep the version
  before it working.

## 5. The domain

The learner has no domain on this Cloudflare account, so production stays on workers.dev. With one, it goes
under `domains` in `cloudflare.config.ts`; [RELEASE.md](RELEASE.md) says what else changes with it.

## 6. Verified before production (added on 20 December 2026)

Before each production release, on staging and for the commit being released:

1. `npm run oracle:staging`: the tools' answers against the answers that the learner worked out from the seed
   rows ([verification/oracle.md](verification/oracle.md)).
2. The browser check: an agent drives a real browser as the made-up people, asks the oracle's questions that
   show a widget, and keeps what it saw in `verification/browser/`. The learner signs in.
3. `VERIFICATION.md` is updated for that commit, and the release is reviewed against [REVIEW.md](REVIEW.md).

A mismatch, an open blocking finding or a check that hasn't run stops the release.

## What this plan leaves out

New tools, alerting and an outside backend for logs. There are no Claude API credits, so the eval gate is
written and wired in, and a manual pass of [TEST-PLAN.md](TEST-PLAN.md) takes its place until there are.
