# Verification: step 17, 24 December 2026, commit `322687a` (tag `step-17-done`)

The evidence that this server works, at the four levels of
[Agentic Application Verification](../docs/agentic-app-verification.md). The bootcamp added this check on 18 December
2026, after the step was tagged, so the evidence is on main (`0ac042d` and later) and the tag stays where it is. The
server is the same in both: since the tag, main has added the oracle's scripts, one test file, this evidence and notes,
and nothing that the server runs. The live server is Worker version `37873a4c`, with that code.

| Level | What ran | Result | Evidence |
| --- | --- | --- | --- |
| 1. Source code | The typecheck and the architecture check (7 rules), on `0ac042d` | pass | [CI run](https://github.com/my5757980/learn-mcp/actions/runs/51527241141), [ARCHITECTURE.md](./ARCHITECTURE.md) |
| 2. Automated tests | On `0ac042d`, 138 test files: 121 in the Workers runtime, the cross-tenant suite in `test/tenancy/` included, and 17 in Node. On 12 December, the 30 eval prompts, asked one by one in claude.ai (Haiku 5.5) and ChatGPT (Free plan) | tests pass; evals 28 of 30 in claude.ai and 29 of 30 in ChatGPT | The same CI run, [evals/manual-pass.md](./evals/manual-pass.md) |
| 3. Browser | Playwright in claude.ai (Opus 5.6), connected to the live server as three made-up people: ten chats, and two choices pressed on the charts | screens: 9 of 9 match the oracle. Answers in words: 2 of 3, because one question was unclear; it matched once it named the months | [verification/browser/results.md](./verification/browser/results.md), with 12 pictures |
| 4. Domain | `npm run oracle`: ten cases against the tools' structured results, money exact to the cent, and one wrong answer that has to be caught | 10 of 10, and the wrong one was caught | [verification/oracle.md](./verification/oracle.md), [verification/oracle-results.md](./verification/oracle-results.md) |

## The two design calls

- **The browser driver: Playwright.** The learner chose it on 20 December 2026, as Claude Code recommended. It costs
  nothing, and it is a script, so step 18 and the capstone can ask the same questions again before a release. It reads
  the text of the server's own screen inside claude.ai, so a program compares the figures, not an eye. The script is
  kept outside this repo, because it is tied to this computer's browser and to how claude.ai's pages look now. Claude
  in Chrome would have needed an extension and a new sign-in, and Chrome DevTools for agents a new install.
- **The oracle: ten questions, and an exact match.** The learner chose a spreadsheet for the answers, and "exactly
  equal" as the rule: money to the cent, the same names in the same order, the same count. They left the choice of the
  questions to Claude Code's recommendation. The ten are what a customer of Stockroom would ask about its sales: a
  month, the whole year, a product whose price changed, a city, the top customers and products, the last day of a
  month, a month without sales, what never sold, and another company's orders. How the answers were worked out, and
  how much Claude Code helped, is in [oracle.md](./verification/oracle.md).

## What failed and what I changed

- **One question was unclear (O06).** It asked which 3 products brought in the most money "in the whole year". The
  spreadsheet took that as its 400 rows, December 2025 to November 2026. Claude took it as January to December 2026:
  the same three products in the same order, but 142,000, 140,450 and 80,750 instead of 154,800, 143,100 and 84,550
  ([picture](./verification/browser/O06-first.png)). The server was right about the months it was asked for: the rows
  give the same amounts. Claude Code listed the mismatch and stopped, and the learner agreed that the question was at
  fault. O06 and O09, which had the same words, now name the months, and both match when they are asked that way. No
  code and no answer changed.
- **Level 4 alone missed it.** `npm run oracle` sends the months itself, so O06 had matched there half an hour
  before. Only a question typed in a chat shows what a person's words turn into.
- **A ranking asked in words shows no chart.** For O05, Claude chose `answer_business_question`, which has no screen,
  and for O06 it chose the chart once and the words once. The answers were right, so nothing changed. The chart's own
  rankings were checked by pressing "Customer" and "Product" on it. The two tools overlap here, as the tool-set review
  in [NOTES.md](./NOTES.md) found.
- **Two evals still fail,** as they did on 12 December: M14 in both apps and M03 in claude.ai. NOTES.md says why.

## What this does not prove

- **ChatGPT at level 3.** The browser check ran in claude.ai only. ChatGPT answered the 30 eval prompts on 12 December,
  and nobody compared its screens with the oracle.
- **Other models.** Level 3 used Opus 5.6 at medium effort. Another model can choose another tool, or other months.
- **Every screen.** The sales chart and the orders table were checked. The order form and the task status screen
  weren't, and neither were the tools that change something.
- **O04 in a chat.** The sales in Karachi were compared over MCP only, because that answer has no screen.
- **Real customers.** Both companies are made up and hold the same 200 orders. Nothing here is about a large company,
  many people at once, or months of real use. On Cloudflare's free plan a busy hour already gets requests stopped, as
  [step 18's staging](../step-18-deploy-and-test/VERIFICATION.md) showed.
- **That the rows are right.** The spreadsheet starts from the rows in the live database, exported as they are. The
  answers fit those rows; whether the rows are true is a question for each customer.
- **An oracle without Claude Code.** No answer came from the server's code, and the learner worked each one out. But
  Claude Code made the spreadsheet, its examples and its guide, so a wrong idea of a question could be on both sides.
- **The exact bytes.** The live version was uploaded on 12 December, 17 minutes before its code was committed
  (`eefe0d9`), so no commit hash ties the two together. Step 18 adds a version number that the server reports.
