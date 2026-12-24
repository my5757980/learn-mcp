# Verification: release 1.0.1, 24 December 2026, commit `53e6fec`

The evidence for the release that is on production, at the four levels of
[Agentic Application Verification](../docs/agentic-app-verification.md). Levels 3 and 4 ran on staging, whose version
is 1.0.1 too: 20 of 20 answers said so on 24 December (Worker version `dc7da610`, tag `v1.0.1`). Levels 1 and 2 ran in
CI on main (`0ac042d`), where the server's code is 1.0.1's: since the release, main has added tests, scripts, evidence
and documents, and nothing that the server runs.

1.0.1 went to production on 13 December 2026, and the bootcamp added this check on 18 December, so this time the check
came after the release. From the next one on it comes first ([RELEASE.md](./RELEASE.md), section 2).

| Level | What ran | Result | Evidence |
| --- | --- | --- | --- |
| 1. Source code | The typecheck, the architecture check (7 rules), and the review of the release against [REVIEW.md](./REVIEW.md) | pass; no finding in the code is open | [CI run](https://github.com/my5757980/learn-mcp/actions/runs/51527241254), [verification/review-1.0.1.md](./verification/review-1.0.1.md) |
| 2. Automated tests | 140 test files: 121 in the Workers runtime, the cross-tenant suite in `test/tenancy/` included, and 19 in Node. One build each for staging and production. On staging, the 20 cross-tenant checks over MCP, again on 24 December. On production's 1.0.1, the 30 eval prompts on 13 December | pass; evals 29 of 30 in claude.ai (Haiku 5.5) and 28 of 30 in ChatGPT (Free plan) | The same CI run, [NOTES.md](./NOTES.md), [TEST-PLAN.md](./TEST-PLAN.md) |
| 3. Browser | Playwright in claude.ai (Opus 5.6), connected to staging as three made-up people: ten chats, and two choices pressed on the charts | screens: 8 of 8 match the oracle. Answers in words: 3 of 4, because one question was unclear; it matched once it named the months | [verification/browser/results.md](./verification/browser/results.md), with 12 pictures |
| 4. Domain | `npm run oracle:staging`: ten cases against the tools' structured results, money exact to the cent, and one wrong answer that has to be caught | 10 of 10, and the wrong one was caught | [verification/oracle.md](./verification/oracle.md), [verification/oracle-results.staging.md](./verification/oracle-results.staging.md) |

**The two design calls** are step 17's: Playwright as the browser driver, and ten questions with an exact match. Who
chose what, and why, is in [step 17's VERIFICATION.md](../step-17-testing-and-observability/VERIFICATION.md). Staging
holds the same seed rows, so the answers are the same.

## What failed and what I changed

- **One question was unclear (O06),** here as in step 17. Asked for the best products "in the whole year", Claude took
  January to December 2026, and the spreadsheet had taken December 2025 to November 2026. The top three were the same,
  with other amounts ([picture](./verification/browser/O06-first.png)). Staging showed why it matters. Asked without
  months, the tool counts every order up to today. The two orders that the cross-tenant checks had placed on
  13 December were enough to put another product third: Wheat Flour 10kg, with 85,550. The learner agreed that the
  question was at fault, not the server. O06 and O09 now name the months, and both match. No code and no answer changed.
- **Cloudflare's free plan stopped some requests.** It [allows 10 ms of CPU a
  request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) and lets a Worker go over that only now
  and then. This server uses about 20 ms for a tool call and 50 for checking a password. After some 350 requests to
  staging in an hour, all of them from these checks, four runs of the comparison in a row stopped while signing in, each
  with a 503 (`exceededCpu` in the logs). After 15 quiet minutes the fifth one passed. No answer was wrong, but a person
  would have seen an error page. Nothing changed yet: the fix is Cloudflare's paid plan, $5 a month, before the first
  paying customer. The learner accepted the limit until 17 January 2027 (finding 7 of the review).
- **A test failed unseen on the day of the release.** It still expected version 1.0.0, and the fork's CI was off until
  17 December. It is fixed, and the review has it as finding 1.
- **One eval prompt fails in claude.ai and two in ChatGPT:** M08 in both, and M14 in ChatGPT. M14's tool can't finish
  in claude.ai either. [TEST-PLAN.md](./TEST-PLAN.md) says why.

## What this does not prove

- **Production's own data and settings.** Levels 3 and 4 ran on staging. Production has the same code, with its own
  database, settings and made-up people. Its cross-tenant checks and the 30 prompts passed on 13 December.
- **ChatGPT and Claude Desktop at level 3.** The browser check ran in claude.ai only. ChatGPT ran the 30 prompts, and
  nobody compared its screens with the oracle.
- **Other models.** Level 3 used Opus 5.6 at medium effort. Another model can choose another tool, or other months.
- **Every screen.** The sales chart and the orders table were checked. The order form and the task status screen were
  only tried on 13 December, on production and without the oracle, and the report ended before anyone could see that
  screen running ([TEST-PLAN.md](./TEST-PLAN.md), section 4).
- **Real customers.** The companies are made up and hold about 200 orders each. Nothing here is about a large company,
  many people at once, or months of real use, and on the free plan a busy hour can end in error pages (above).
- **An oracle without Claude Code.** No answer came from the server's code, but Claude Code made the spreadsheet and
  its guide ([oracle.md](./verification/oracle.md)).
