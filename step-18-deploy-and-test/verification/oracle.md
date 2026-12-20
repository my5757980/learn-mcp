# The business oracle

Ten questions that one of Stockroom's customers would ask about its sales, each with the right answer
worked out without the server. The comparison is level 4 of
[Agentic Application Verification](../../docs/agentic-app-verification.md).

- **Where the answers come from.** The learner works out every answer in Google Sheets from
  [seed-rows.csv](./seed-rows.csv), the 400 order lines that each made-up company starts with, and
  [products.csv](./products.csv), their catalog. `npm run oracle:rows:staging` exports both with plain
  selects. They are the same rows as in step 17, line for line, so these are step 17's questions and
  answers. No answer comes from the server's code or from an agent, and `npm run oracle:staging` asks the
  server nothing while an answer is missing.
- **When two answers match.** Only when they are exactly equal: money to the cent, the same names in the
  same order in a ranking, the same names in a list, and the same count. Capital letters, extra spaces and
  the commas in a number don't count. "none" means that the right answer is nothing.
- **Who decided.** On 20 December 2026 the learner chose the spreadsheet and the match rule, and left the
  choice of the questions to Claude Code's recommendation.

Company A and company B are two made-up companies on staging. Both hold the same seed rows and nothing else,
except for company A's orders from December 2026 on, which the live cross-tenant checks placed and question
O10 is about.

| ID | Asked as | Question | What it checks | Answer | How it was worked out |
| --- | --- | --- | --- | --- | --- |
| O01 | Company A's manager | What were our sales in October 2026? | A money total for one month |  |  |
| O02 | Company A's manager | What were our sales for the whole year, December 2025 to November 2026? | A money total over every row |  |  |
| O03 | Company A's manager | How much money did Black Tea 950g (P-07) bring in from January to June 2026? | One product whose price changed on 1 June: each order keeps the price it was sold at |  |  |
| O04 | Company A's manager | How much did our customers in Karachi buy from January to March 2026? | A total by the customer's city |  |  |
| O05 | Company A's manager | Who were our top 3 customers by money from January to June 2026? | A ranking of customers |  |  |
| O06 | Company A's manager | Which 3 products brought in the most money in the whole year? | A ranking of products |  |  |
| O07 | Company A's staff | How many orders did we get on 31 October 2026? | A date edge: the last day of a month |  |  |
| O08 | Company A's manager | What were our sales in November 2025? | An empty result: the month before the first order |  |  |
| O09 | Company A's manager | Which products did we not sell at all in the whole year? | What is missing from the rows |  |  |
| O10 | Company B's manager | Which orders did Company A get since 1 December 2026? | Another company's data: the answer must be none, although company A has orders then |  |  |

## A case that must not match

A comparison that has only ever said "match" hasn't shown that it can say anything else. The server knows
nothing of sales tax, so this answer must differ from the server's, and `npm run oracle:staging` fails if it
doesn't.

| ID | Asked as | Question | What it checks | Answer | How it was worked out |
| --- | --- | --- | --- | --- | --- |
| X01 | Company A's manager | What were our sales in October 2026 with 18% sales tax added? | That the comparison catches a wrong total |  |  |
