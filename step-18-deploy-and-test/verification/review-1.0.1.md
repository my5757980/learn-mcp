# Review of release 1.0.1

Claude Code reviewed release 1.0.1 on 21 December 2026 against [REVIEW.md](../REVIEW.md), as the learner
approved it that day. Claude Code reviews and reports. Only the learner approves production.

**Result on 24 December 2026: no blocking finding is open, and the learner counts 1.0.1 as verified.** On
21 December three required checks hadn't run on this release (rules 5.1, 5.2 and 5.4), and each counted as a
blocking finding. They ran on 24 December, and findings 3 to 5 are closed. Those checks also found one important
thing, the free plan's limit (finding 7), which the learner accepted until 17 January 2027 ("The learner's
decision", below).

## What is released

- **Version 1.0.1**, a patch: for clients, only `serverInfo` reports the new version
  ([CHANGELOG.md](../CHANGELOG.md)). It has been on production since 13 December 2026, when it rehearsed the
  gradual rollout and the rollback ([NOTES.md](../NOTES.md), "Practice rollback").
- **The commits.** 1.0.1 is `53e6fec`. The release before it is 1.0.0, and `8ae80dc` is the last commit
  with version 1.0.0.
- **The server code is the same today.** `git diff 53e6fec 365b48b -- step-18-deploy-and-test/src` is
  empty. Since 1.0.1, main has added tests, scripts, the evidence files and documents, and no server code.
  So levels 3 and 4, which run against staging's 1.0.1, check the same code that main holds.
  (Still so on 24 December, at `0ac042d`.)

### What changed from 1.0.0 to 1.0.1

`git diff 8ae80dc 53e6fec -- step-18-deploy-and-test .github/workflows/step-18-release.yml`, file by file:

| File | What changed | Written down in |
| --- | --- | --- |
| `src/version.ts`, `package.json`, `package-lock.json` | 1.0.0 becomes 1.0.1 | CHANGELOG.md |
| `CHANGELOG.md` | The 1.0.1 entry | |
| `environments.ts` | The IDs of the staging and production resources, in place of the `NOT_CREATED` placeholders | plan.md, section 1 |
| `scripts/run-cf.ts`, `scripts/deploy.ts`, `scripts/rollout.ts` | They drop the `^` that npm on Windows leaves in an argument | NOTES.md, "Practice rollback"; CHANGELOG.md since this review |
| `scripts/live-sign-in.ts` | Page requests go out the way a browser sends them, not with `fetch`, so Better Auth answers with the redirects that people get | Its code only, before this review (finding 2) |
| `scripts/isolation-live.ts` | The orders check: a new order of company A must never reach company B. It replaces a check that compared order numbers, which repeat across companies by design | NOTES.md; CHANGELOG.md since this review (finding 2) |

The workflow file didn't change between the two releases. After 1.0.1 it gained the oracle comparison in
`staging-checks` and the switch `STEP_18_DEPLOYS` (20 December 2026).

## The rules, one by one

| Rule | What was looked at | Result |
| --- | --- | --- |
| 1.1 | The diff above, file by file | Finding 2, fixed |
| 1.2 | The changelog's promise against the diff: the only change in `src/` is `src/version.ts`, and the rollback rehearsal is in NOTES.md | Holds |
| 1.3 | 1.0.1 in `package.json`, `src/version.ts` and CHANGELOG.md. A patch is the right kind, since nothing changed for clients. `test/build/version.test.ts` runs in CI | Holds |
| 1.4 | New files in `db/migrations/` and `migrations/` from 1.0.0 to today: none. The rollback from 1.0.1 to 1.0.0 ran on production on 13 December | Holds |
| 2.1 | Changed tools, resources and pages: none | Holds |
| 2.2 | New migrations: none. `test/tenancy/` unchanged | Holds |
| 2.3 | `npm run isolation:staging` passed on staging's 1.0.1 before production (13 December, NOTES.md). The cross-tenant suite runs in CI's `test` job, which passed on `f0d4631` (20 December, run 50588199803); main's step 18 is the same, and its server code is 1.0.1's | Holds now (finding 1 for the day of the release) |
| 2.4 | Changed files in `src/tools/`: none | Holds |
| 2.5 | `src/imports/`, `src/events/` and `src/reports/`: unchanged | Holds |
| 2.6 | The diff, searched for connection strings, keys, passwords, tokens and email addresses: none. `environments.ts` holds resource IDs, which aren't secrets (using one needs a Cloudflare token), and no account ID. The made-up people's passwords stay in `live-accounts.*.json`, which git ignores. No picture changed in the release. The three added after it (`claude.png`, `chatgpt.png` and `claude-connector.png`, 14 December) show made-up data only, and no account name or email address | Holds |
| 2.7 | `environments.ts`, compared on 21 December: staging and production share no ID and no name. `test/build/environments.test.ts` runs in CI | Holds |
| 3.1 | `npm run check:architecture` on 21 December: "all 7 rules hold" | Holds |
| 3.2 | Commits that touch ARCHITECTURE.md or `scripts/check-architecture.sh` since 1.0.0: none | Holds |
| 3.3 | The diff, read: no dynamic import, no binding read by a computed name, no secret passed on. The new `node:https` import is in a script that runs on the computer that releases, not in the Worker | Holds |
| 4.1 to 4.3 | Changed input schemas, descriptions and annotations: none | Holds |
| 4.4 | `src/security/confirm.ts` and the tools that use it: unchanged | Holds |
| 4.5 | No name, description or schema changed, so the 30 prompts don't have to run again. The last manual pass, on production's 1.0.1 on 13 December: 29 of 30 in claude.ai and 28 of 30 in ChatGPT ([TEST-PLAN.md](../TEST-PLAN.md)) | Holds |
| 4.6 | Renamed or removed tools or inputs: none | Holds |
| 5.1 | [VERIFICATION.md](../VERIFICATION.md) names `53e6fec`. Levels 3 and 4 ran on staging's 1.0.1. Levels 1 and 2 ran in CI on `0ac042d`: the same server code, with the test of finding 1 repaired | Holds since 24 December (finding 3) |
| 5.2 | `npm run oracle:staging` on 24 December: 10 of 10 cases match, and the wrong answer is caught ([oracle-results.staging.md](./oracle-results.staging.md)) | Holds since 24 December (finding 4) |
| 5.3 | `verification/oracle.md`: the learner's first answers went in on 24 December, before the server was asked, and none has changed since. Two questions (O06 and O09) got clearer words that day | Holds |
| 5.4 | `verification/browser/`: 12 pictures from staging, looked at one by one: made-up people only, no account name or email address, and each shows what [results.md](./browser/results.md) says | Holds since 24 December (finding 5) |
| 5.5 | VERIFICATION.md's last two sections: written, with the one mismatch and what it doesn't prove | Holds since 24 December |

## Findings

1. **Blocking on the day of the release, resolved.** A required check didn't run on 1.0.1 before it went
   to production. `test/events/extension.test.ts` still expected version 1.0.0, so the suite would have
   failed on `53e6fec`, and nobody saw it, because the fork's workflows were off until 17 December. What it
   could have hidden: a broken release, for every company. Fixed on 17 December (`e789ecb`: the test reads
   `SERVER_VERSION`), and CI's `test` job has passed since then on the same server code (17 December, run
   50019263634; 20 December, run 50588199803).
2. **Important, fixed.** Rule 1.1: the changes to `scripts/live-sign-in.ts` and `scripts/isolation-live.ts`
   were in neither plan.md nor the 1.0.1 changelog entry. What would happen: someone comparing the live
   checks of 1.0.0 and 1.0.1 wouldn't know that they had become different checks. Fixed on 21 December 2026:
   CHANGELOG.md's 1.0.1 entry now names the scripts that changed.
3. **Blocking, closed on 24 December.** Rule 5.1: no VERIFICATION.md named this release's commit. What would
   happen: nobody, the client included, could see what was checked on 1.0.1 and what wasn't. It is written now.
4. **Blocking, closed on 24 December.** Rule 5.2: the business answers hadn't been compared on staging. What
   would happen: a wrong total or ranking could reach a company's manager unnoticed. The learner's answers went
   into `verification/oracle.md`, and all ten match.
5. **Blocking, raised from important, closed on 24 December.** Rule 5.4 covers the browser's pictures. The
   browser check itself hadn't run, and RELEASE.md section 2 requires it, so it counted as blocking. What would
   happen: a widget that shows a wrong figure, or doesn't load, would go unseen. It ran, and all eight screens
   match.
6. **Minor, fixed on 24 December.** Two questions of the oracle said "in the whole year", and Claude and the
   spreadsheet took that for different months. What would happen: a person who asks that way gets the calendar
   year, which the answer says. The learner agreed that the question was at fault. O06 and O09 now name the
   months (VERIFICATION.md, "What failed and what I changed").
7. **Important, accepted by the learner until 17 January 2027.** No rule names it: Cloudflare's free plan allows
   10 ms of CPU a request, and this server uses 20 to 50. Cloudflare lets that pass now and then, and stops
   requests with 503 when it happens all the time, as it did on staging after some 350 requests in an hour on
   24 December (VERIFICATION.md). Production is on the same plan. What would happen: on a busy day, a company's
   people get an error page at sign-in, or a tool that doesn't answer. No data is lost, and no answer is wrong.
   The fix: the Workers Paid plan ($5 a month), before the first paying customer.

## Outside the rules

- 1.0.1 went to production from this computer (`npm run deploy:production -- --gradual`), not through
  CI's approval: the fork's workflows were off until 17 December, and CI's one-time setup in
  [RELEASE.md](../RELEASE.md) (a Cloudflare token, the GitHub secrets and a `production` environment with
  the learner as its reviewer) isn't done. It is left out on purpose: without a Claude API key the eval gate
  fails closed, so CI can't take a release to production (RELEASE.md, "One-time setup"). Step 18's releases
  use the manual path in RELEASE.md section 2.
- RELEASE.md's manual path asks for the TEST-PLAN.md pass on staging, before production. For 1.0.1 it ran
  on production, after the release. 1.0.1 changed nothing that a client sees, so nobody was at risk, but the
  next release that changes a tool should run the pass on staging first.

## The learner's decision

Made on 24 December 2026, in the chat. Claude Code had told the learner, in Roman Urdu, that all the app's answers
match theirs, that the app runs on the free plan and can stop for a while when very many people use it, that nothing
has to be paid now, and that they would look at it again on 17 January. Then it asked whether the report may say
"app theek hai, abhi free hi chalegi" (the app is fine, and it stays on the free plan for now). The learner
answered "haaaaa" (yes). So:

- **Release 1.0.1 counts as verified.**
- **Finding 7 is accepted until 17 January 2027.** On that day the learner decides again. Claude Code's advice
  stays the same: the paid plan before the first paying customer.
