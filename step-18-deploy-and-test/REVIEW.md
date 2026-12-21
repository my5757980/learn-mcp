# Review rules

Every release is reviewed against these rules before the learner approves production
([RELEASE.md](RELEASE.md), section 2). Claude Code reviews and reports. It doesn't approve: only the learner does.

**Status:** approved by the learner on 21 December 2026, with no changes ("rules manzoor"). Before approving,
they read a summary of these rules in Roman Urdu that Claude Code wrote for them.

## How to review a release

1. **Say what is released:** the version, the commit, and everything that changed since the last release, with
   `git diff <last release> <this commit> -- step-18-deploy-and-test .github/workflows/step-18-release.yml`.
2. **Go through the rules in order.** For each one, look at what its second column names, and write down what was
   looked at, also when nothing is wrong.
3. **Write each finding** in `verification/review-<version>.md`: its severity, the rule, the file and line, and what
   would happen to whom.
4. **After a fix,** run the checks that the fix touches again, update the evidence, and review the change again.
5. **If the work has to leave the plan,** change [plan.md](plan.md), say why, and wait for the learner's approval.

| Severity | It means | What happens |
| --- | --- | --- |
| **Blocking** | Someone could see or change another company's data or do more than their role allows, a secret could leak, data could be lost, a business answer is wrong, or the release can't be undone | Production waits until it is fixed and checked again |
| **Important** | A person would meet an error or a confusing answer, or the next change becomes risky | Fixed in this release, or the learner accepts it in writing with a date for the fix |
| **Minor** | Wording or tidiness | Noted |

A required check that hasn't run, or ran on another commit, counts as a blocking finding.

## The rules

The severity in the last column is the usual one. A reviewer can raise it and says why; only the learner lowers it.

### 1. The plan, and nothing outside it

| Rule | Look at | Broken |
| --- | --- | --- |
| 1.1 Every change belongs to plan.md or to this version's changelog entry | The whole diff, file by file | Important; blocking when a tool behaves in a way nobody approved |
| 1.2 What this release promises is all there | The changelog entry against the diff | Important |
| 1.3 The version is the same in `package.json`, `src/version.ts` and CHANGELOG.md, and it is the right kind (patch, minor, major) | `test/build/version.test.ts`, the changelog | Important |
| 1.4 The version before this one still runs on the new schema, so a rollback works | Each new file in `db/migrations/` and `migrations/`: it only adds | Blocking |

### 2. Companies apart, permissions and secrets

| Rule | Look at | Broken |
| --- | --- | --- |
| 2.1 The company and the person come only from the verified token | The inputs of every changed tool, resource and page | Blocking |
| 2.2 Every table with business rows has the company in its key and row-level security forced, and the connector role can't bypass it | New migrations, `test/tenancy/` | Blocking |
| 2.3 The cross-tenant suite passes, and `npm run isolation:staging` passes on this version | The CI run, the check's output | Blocking |
| 2.4 Each tool checks the role and the scope on the server, whatever the client shows | Changed files in `src/tools/`, their tests | Blocking |
| 2.5 Background work checks the person's membership and role again right before it changes something | `src/imports/`, `src/events/`, `src/reports/` | Blocking |
| 2.6 No secret, password, token, connection string or real person's details are in the code, the logs, an error, a screenshot or the evidence | The diff, `test/observability/`, the pictures | Blocking |
| 2.7 Environments share nothing | `test/build/environments.test.ts` | Blocking |

### 3. The boundaries in ARCHITECTURE.md

| Rule | Look at | Broken |
| --- | --- | --- |
| 3.1 All seven rules hold | `npm run check:architecture` | Blocking |
| 3.2 No rule and the code it governs change in the same commit | The commits that touch ARCHITECTURE.md or `scripts/check-architecture.sh` | Important |
| 3.3 Nothing goes around the check in a way it can't see: a dynamic import, a binding read as `env[name]`, a secret passed on in another variable | The diff, by reading it | Blocking |

### 4. The tools, as the model reads them

| Rule | Look at | Broken |
| --- | --- | --- |
| 4.1 Every input is a strict schema with limits, and an unknown argument is refused | Changed input schemas | Important |
| 4.2 A description says what the tool does, when to use another one, and nothing the tool doesn't do | Changed descriptions, against the code | Important |
| 4.3 The annotations are true: `readOnlyHint` only when nothing is written, `destructiveHint` when something can be lost | Changed annotations, against the code | Important |
| 4.4 A tool that removes something or can't be undone asks first, with a sealed confirmation | `src/security/confirm.ts` and the tools that use it | Blocking |
| 4.5 After a change to a name, a description or a schema, the 30 prompts run again and at least 28 pass | The eval gate, or the manual pass in TEST-PLAN.md | Blocking |
| 4.6 A renamed or removed tool or input makes a major version | The changelog | Important |

### 5. The evidence

| Rule | Look at | Broken |
| --- | --- | --- |
| 5.1 VERIFICATION.md names the commit being released, and its four levels ran on that commit | VERIFICATION.md | Blocking |
| 5.2 Every oracle case came out as it should on staging | `npm run oracle:staging` | Blocking |
| 5.3 No oracle answer changed in this release, unless the learner worked it out again and says why | The diff of `verification/oracle.md` | Blocking |
| 5.4 The browser's pictures come from staging, show only made-up people, and match what the file says about them | `verification/browser/` | Important |
| 5.5 Failures, and what the evidence doesn't prove, are written down | VERIFICATION.md's last two sections | Important |
