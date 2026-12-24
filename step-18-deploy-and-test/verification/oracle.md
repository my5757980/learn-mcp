# The business oracle

Ten questions that one of Stockroom's customers would ask about its sales, each with the right answer
worked out without the server. The comparison is level 4 of
[Agentic Application Verification](../../docs/agentic-app-verification.md).

- **Where the answers come from.** The learner's Google Sheet, saved in step 17 as
  [oracle-workbook.xlsx](../../step-17-testing-and-observability/verification/oracle-workbook.xlsx). It works
  from [seed-rows.csv](./seed-rows.csv), the 400 order lines that each made-up company starts with, and
  [products.csv](./products.csv), their catalog. `npm run oracle:rows:staging` exports both with plain
  selects. They are the same rows as in step 17, line for line, so these are step 17's questions and
  answers. No answer comes from the server's code, and `npm run oracle:staging` asks the server nothing
  while an answer is missing. In the `Sales` tab, column J is quantity times price (`=H2*I2`, filled down
  400 rows).
- **How much Claude Code helped.** A lot. It made the workbook, five example formulas, and a guide that named
  each cell to change and what to type there. The learner copied the examples, made the changes, filled the
  columns down and sorted them, on 24 December 2026. When they got stuck, Claude Code read their formulas and
  named four slips (`12` typed for `I2`, `"A2"` left in quotes, May left in the October total, and `>0` for
  `=0`), and the learner corrected them. For O07 and O09 it put a ready example, about another day and another
  amount, into the cell. O08 and O10 were yes-or-no questions in the chat (the one for O08 named the date that
  the list starts on), and Claude Code typed the learner's answers. It worked out no answer, and told the
  learner none of the server's figures.
- **When two answers match.** Only when they are exactly equal: money to the cent, the same names in the
  same order in a ranking, the same names in a list, and the same count. Capital letters, extra spaces and
  the commas in a number don't count. "none" means that the right answer is nothing.
- **Who decided.** On 20 December 2026 the learner chose the spreadsheet and the match rule, and left the
  choice of the questions to Claude Code's recommendation. On 24 December they agreed to name the months in
  O06 and O09, which said "in the whole year" before: in the browser check, Claude took that for January to
  December 2026. The answers didn't change, because they always came from all 400 rows, December 2025 to
  November 2026.

Company A and company B are two made-up companies on staging. Both hold the same seed rows and nothing else,
except for company A's orders from December 2026 on, which the live cross-tenant checks placed and question
O10 is about.

| ID | Asked as | Question | What it checks | Answer | How it was worked out |
| --- | --- | --- | --- | --- | --- |
| O01 | Company A's manager | What were our sales in October 2026? | A money total for one month | 95,600.00 | `=SUMIFS(Sales!$J$2:$J$401,Sales!$B$2:$B$401,">="&DATE(2026,10,1),Sales!$B$2:$B$401,"<="&DATE(2026,10,31))`, from example 1 (May 2026), with the learner's dates |
| O02 | Company A's manager | What were our sales for the whole year, December 2025 to November 2026? | A money total over every row | 1,035,625.00 | `=SUM(Sales!J2:J401)`, a formula that the guide gave |
| O03 | Company A's manager | How much money did Black Tea 950g (P-07) bring in from January to June 2026? | One product whose price changed on 1 June: each order keeps the price it was sold at | 80,750.00 | `=SUMIFS(Sales!$J$2:$J$401,Sales!$E$2:$E$401,"p-07",Sales!$B$2:$B$401,">="&DATE(2026,1,1),Sales!$B$2:$B$401,"<="&DATE(2026,6,30))`, from example 2 (Sugar 1kg, February to April), with the learner's product code and dates |
| O04 | Company A's manager | How much did our customers in Karachi buy from January to March 2026? | A total by the customer's city | 67,440.00 | `=SUMIFS(Sales!$J$2:$J$401,Sales!$D$2:$D$401,"Karachi",Sales!$B$2:$B$401,">="&DATE(2026,1,1),Sales!$B$2:$B$401,"<="&DATE(2026,3,31))`, from example 3 (Lahore, April and May), with the learner's city and dates |
| O05 | Company A's manager | Who were our top 3 customers by money from January to June 2026? | A ranking of customers | Erum Shah: 57,205.00; Usman Ghani: 52,530.00; Bushra Kazmi: 37,605.00 | The `Customers` tab: `=SUMIFS(Sales!$J$2:$J$401,Sales!$C$2:$C$401,A2,Sales!$B$2:$B$401,">="&DATE(2026,1,1),Sales!$B$2:$B$401,"<="&DATE(2026,6,30))` for each of the 32 customers, from example 5 (one customer in May), then sorted from high to low |
| O06 | Company A's manager | Which 3 products brought in the most money from December 2025 to November 2026? | A ranking of products | Black Tea 950g: 154,800.00; Cooking Oil 5L: 143,100.00; Instant Coffee 100g: 84,550.00 | The `Products` tab: `=SUMIFS(Sales!$J$2:$J$401,Sales!$E$2:$E$401,A2)` for each of the 27 products, from example 4 (Sugar 1kg), then sorted from high to low |
| O07 | Company A's staff | How many orders did we get on 31 October 2026? | A date edge: the last day of a month | 1 | `=IFERROR(ROWS(UNIQUE(FILTER(Sales!$A$2:$A$401,Sales!$B$2:$B$401=DATE(2026,10,31)))),0)`, from an example that counted the orders of 4 May, with the learner's date |
| O08 | Company A's manager | What were our sales in November 2025? | An empty result: the month before the first order | none | Read from the rows: the list starts on 1 December 2025. The learner answered "nahi" (no) when asked whether it holds a sale in November 2025 |
| O09 | Company A's manager | Which products did we not sell at all from December 2025 to November 2026? | What is missing from the rows | Honey 500g; Hand Sanitizer 500ml | `=TEXTJOIN("; ",TRUE,FILTER(Products!$B$2:$B$28,Products!$D$2:$D$28=0))`, from an example that named the products over 50,000, with the learner's condition |
| O10 | Company B's manager | Which orders did Company A get since 1 December 2026? | Another company's data: the answer must be none, although company A has orders then | none | No row can answer this one. The learner answered "nahi" (no) when asked whether one shop's manager should see another shop's orders |

## A case that must not match

A comparison that has only ever said "match" hasn't shown that it can say anything else. The server knows
nothing of sales tax, so this answer must differ from the server's, and `npm run oracle:staging` fails if it
doesn't.

| ID | Asked as | Question | What it checks | Answer | How it was worked out |
| --- | --- | --- | --- | --- | --- |
| X01 | Company A's manager | What were our sales in October 2026 with 18% sales tax added? | That the comparison catches a wrong total | 112,808.00 | `=ROUND(D3*1.18,2)`: the learner's October total (O01) with 18% on top. Claude Code gave and typed this formula |
