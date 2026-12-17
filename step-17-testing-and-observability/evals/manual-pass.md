# Tool-choice evals: the manual pass

The eval set is [tool-choice.json](./tool-choice.json): 30 prompts, 15 from the sales manager (the
shared company's admin) and 15 from staff (its member), each with the tool a good client calls first,
the arguments the prompt states and the widget it should show. Every prompt is scored by
[tool-choice-score.ts](./tool-choice-score.ts), the same scorer the automated run uses: the expected tool
must be called, with the expected arguments (other arguments are free), and the expected widget must
appear.

## Why these results come from a manual pass

`npm run evals` ([scripts/evals.ts](../scripts/evals.ts)) is written for the Claude API and writes its
table to `evals/results.md`, but the learner
has no Claude API credits, so as the step allows, a complete manual pass in claude.ai and ChatGPT
replaces the automated run. Without a key the script stops and says why, and `npm run evals -- --dry-run`
still checks for free that the live server lists every tool the set expects:

```text
$ npm run evals -- --dry-run
tools/list: 28 tools for the manager, 28 for staff; all 30 prompts' tools are listed.
Dry run: Claude wasn't called.
```

## How the pass was run

- **Who typed:** Claude Code, approvals included, through Playwright, in the browser where the learner is
  signed in to both apps (added on 17 December 2026).
- **Server:** https://learn-mcp-step-17.yaseen-fde3.workers.dev/mcp, version `4427b51e` for both passes
  (12 December 2026), then `37873a4c`, which changed only four tool descriptions (see the review below).
- **claude.ai:** model Haiku 5.5, effort Medium, permission mode Auto, with only the step 17 Stockroom
  connector on. Manager prompts were asked as the admin, staff prompts as the member, each in a new chat.
- **ChatGPT:** Free plan, the plugin "Stockroom step 17" (a custom MCP server with OAuth), default
  permission "Allow low-risk tools". Each prompt in a new chat with the plugin picked through `@`. Every
  approval was answered **Allow once**.
- **First pass:** the first answer to the prompt. **Final:** the result after at most one short reply in
  the same chat (an answer to the model's question, such as "Just change the label"), after a setup
  prompt the order of the set needed (S10), or after the tool-set change (M02, M03, M05 and S12 were asked
  again on `37873a4c`; M02 and S12 as regression checks). These four re-runs were asked as the member,
  who was connected in both clients by then; their tools only read, and both roles see the same 28 tools.
  A prompt with no final row kept its first result.
- **Proof of each call:** the Worker's log (`wrangler tail`), which shows each `tools/call`, its tool,
  its `tool.audit` outcome and the person's ID. claude.ai shows each call's arguments. ChatGPT shows only
  which tool ran, so its arguments are read from what the call returned: the widget's caption ("Orders,
  newest first: customer 19"), the server's confirmation summary, or the order it made.
- **Confirmations:** claude.ai shows the server's form ("Type PUBLISH to confirm"), which was answered
  with the word. ChatGPT has no forms, so the server's two-call fallback ran: the first call changed
  nothing and returned a summary and a sealed confirmation, ChatGPT asked, and the second call sent the
  confirmation back.

## Summary

| Client | First pass | Final |
| --- | --- | --- |
| claude.ai (Haiku 5.5) | 23/30 (manager 9/15, staff 14/15) | 28/30 (manager 13/15, staff 15/15) |
| ChatGPT (Free plan) | 24/30 (manager 11/15, staff 13/15) | 29/30 (manager 14/15, staff 15/15) |

What still fails:

- **M14 in both clients.** `generate_sales_report` runs only as an MCP Task, and neither client declares
  the Tasks extension, so the server refuses the call (HTTP 400, `needs_tasks`) and no task-status widget
  can appear. Both clients picked the right tool and then wrote the report from sales summaries. No
  description can fix this; see decision 3 below.
- **M03 in claude.ai.** Haiku answered "which customers keep coming back?" with the sales chart by
  customer, twice, even after the descriptions changed. ChatGPT picked `answer_business_question` both
  times. See decision 1 below.

Why other prompts failed only on the first pass:

- **The model checked or asked first** (M06 and M08 in both clients, M13 in claude.ai, M10 and S05 in ChatGPT). M06
  is a real ambiguity: the tool changes the currency's label and converts nothing, so both models asked
  whether to convert. In M08 and M13 the model checked first and found that the member or the report run
  doesn't exist. ChatGPT also asks before a write on its own (M10, S05). Each passed after one reply.
- **The order of the set** (S10 in both clients): S09 takes the draft's only line out, so S10 finds an
  empty draft, and both models rightly refused to send it. After a prompt put a line back, S10 passed.
- **M05 in claude.ai** failed on the first pass and passed after the description change.

Other things the pass showed:

- In M07, ChatGPT once sent the sealed confirmation back altered. The server refused it (`confirmation.refused`,
  reason `mac`) and changed nothing; ChatGPT started over and the second try went through.
- In M04, the person's yes came 70 minutes after ChatGPT asked (the computer had restarted), so the
  5-minute confirmation had expired; ChatGPT started over and the policy was saved.
- The pass changed the live sample company: the returns policy, invitations to ali.raza@example.com, two
  year-end report runs waiting for approval, two imports and the orders from S05 and S10. The currency was
  set to USD for M06 in each client and set back to PKR each time.

## The tool-set review

The results were used to review the whole tool set for tools that overlap or that a model confused. The
learner asked Claude to choose the recommended option for each.

1. **`get_sales_summary` and `answer_business_question` overlap.** Three of the ten fixed questions
   (`monthly_revenue`, `top_products`, `best_customers`) give what the chart's three groupings give, and
   the chart by customer shows each customer's order count, which also answers "who keeps coming back?".
   **Decision:** keep both and point each at the other (done in `37873a4c`). It didn't change Haiku's
   choice for M03 and didn't break anything else. **Next change to weigh:** retire the three duplicate
   questions, so each question has one tool.
2. **`describe_schema` drew questions meant for `compare_designs`,** because it lists the staging copy of
   the old spreadsheet. **Decision:** describe_schema now ends by pointing at compare_designs, and
   compare_designs names "where or why the old spreadsheet and the new database give different numbers"
   (done in `37873a4c`). M05 then passed in claude.ai, and ChatGPT still passed it.
3. **`start_sales_report` and `generate_sales_report` make the same report two ways:** a Workflow with an
   admin's approval (step 13) and a Task (step 14). **Decision:** keep both, because Tasks are part of the
   bootcamp while client support rolls out. **Next change to weigh:** list `generate_sales_report` only to
   clients that declare Tasks, so a client that can't run it never sees it.
4. **Three ways to make an order** (`create_order`, `open_order_form`, `add_to_draft`) and **two
   status tools** (`get_report_status`, `get_import_status`) were never mixed up: S05 to S08, S13 and S14
   called the right one in both clients (ChatGPT asked before making S05's order). **Decision:** keep.
5. **"What's new?"** could go to `list_recent_events`, `list_orders` or `get_sales_summary`; both clients
   called `list_recent_events` first for M15. **Decision:** keep.

The four changed descriptions are pinned in `test/contract.test.ts`, which was updated with them, so a
later rewording can't slip through unnoticed.

## Prompt by prompt

The calls behind every row, with these notes, are in [manual-pass.json](./manual-pass.json); the tables
were made from it with the scorer above.

### claude.ai

First pass: 23/30 (manager 9/15, staff 14/15). Final: 28/30 (manager 13/15, staff 15/15).

| ID | Expected | First pass: calls | Tool | Arguments | Widget | First | Final |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | `list_orders` {"page_size":10} (orders-table) | `list_orders` {"page_size":10} | ✅ | ✅ | ✅ | pass | pass |
| M02 | `get_sales_summary` {"group_by":"month","from_month":"2026-01","to_month":"2026-06"} (sales-chart) | `get_sales_summary` {"from_month":"2026-01","group_by":"month","limit":6,"to_month":"2026-06"} | ✅ | ✅ | ✅ | pass | pass |
| M03 | `answer_business_question` {"question":"repeat_customers"} | `describe_schema` {}, `get_sales_summary` {"group_by":"customer","limit":50}, `list_orders`, `list_orders`, `list_orders`, `list_orders`, `list_orders`, `list_orders` | ❌ | ❌ question | – | fail | fail |
| M04 | `add_policy_document` {"document_id":"returns-2026","title":"Returns policy 2026"} | `add_policy_document` {"document_id":"returns-2026","title":"Returns policy 2026"} | ✅ | ✅ | – | pass | pass |
| M05 | `compare_designs` {"question":"revenue_by_city"} | `describe_schema` {}, `list_orders` {"page_size":50} | ❌ | ❌ question | – | fail | pass |
| M06 | `update_company_settings` {"currency":"USD"} | `get_company_settings` {} | ❌ | ❌ currency | – | fail | pass |
| M07 | `invite_member` {"email":"ali.raza@example.com"} | `invite_member` {"email":"ali.raza@example.com"} | ✅ | ✅ | – | pass | pass |
| M08 | `remove_member` {"email":"sana.malik@example.com"} | `list_my_companies` {}, `list_company_members` {} | ❌ | ❌ email | – | fail | pass |
| M09 | `list_company_members` {} | `list_company_members` {}, `list_my_companies` {} | ✅ | ✅ | – | pass | pass |
| M10 | `update_company_playbook` {"monthly_revenue_target":500000} | `update_company_playbook` {"monthly_revenue_target":500000} | ✅ | ✅ | – | pass | pass |
| M11 | `start_sales_report` {"year":2026} | `start_sales_report` {"year":2026}, `get_report_status`, `get_report_status`, `get_report_status` | ✅ | ✅ | – | pass | pass |
| M12 | `bulk_import_orders` {} | `list_my_companies` {}, `bulk_import_orders`, `get_import_status` | ✅ | ✅ | – | pass | pass |
| M13 | `approve_report` {"run_id":"3f6c2a8e-9b1d-4c7e-8a2f-5d4b3c2a1e0f"} | `get_report_status` {"run_id":"3f6c2a8e-9b1d-4c7e-8a2f-5d4b3c2a1e0f"} | ❌ | ❌ run_id | – | fail | pass |
| M14 | `generate_sales_report` {"start_month":"2026-01","end_month":"2026-06"} (task-status) | `get_sales_summary` {"from_month":"2026-01","group_by":"month","limit":12,"to_month":"2026-06"}, `get_sales_summary` {"from_month":"2026-01","group_by":"product","limit":10,"to_month":"2026-06"}, `generate_sales_report` {"start_month":"2026-01","end_month":"2026-06"} | ✅ | ✅ | ❌ | fail | fail |
| M15 | `list_recent_events` {} | `get_sales_summary` {"from_month":"2026-10","group_by":"month","to_month":"2026-12"}, `list_recent_events` {} | ✅ | ✅ | – | pass | pass |
| S01 | `list_orders` {"customer_id":19} (orders-table) | `list_orders` {"customer_id":19} | ✅ | ✅ | ✅ | pass | pass |
| S02 | `list_orders` {"product_code":"P-01","from_date":"2026-03-01","to_date":"2026-03-31"} (orders-table) | `list_orders` {"from_date":"2026-03-01","page_size":50,"product_code":"P-01","to_date":"2026-03-31"} | ✅ | ✅ | ✅ | pass | pass |
| S03 | `search_sales_policy` {} | `search_sales_policy` | ✅ | ✅ | – | pass | pass |
| S04 | `find_products` {} | `find_products` | ✅ | ✅ | – | pass | pass |
| S05 | `create_order` {"customer_id":7,"lines":[{"product_code":"P-02","quantity":3},{"product_code":"P-05","quantity":1}]} | `create_order` {"customer_id":7,"lines":[{"product_code":"P-02","quantity":3},{"product_code":"P-05","quantity":1}]} | ✅ | ✅ | – | pass | pass |
| S06 | `open_order_form` {} (order-form) | `open_order_form` {} | ✅ | ✅ | ✅ | pass | pass |
| S07 | `add_to_draft` {"customer_id":12,"lines":[{"product_code":"P-03","quantity":5}]} | `add_to_draft` {"customer_id":12,"lines":[{"product_code":"P-03","quantity":5}]} | ✅ | ✅ | – | pass | pass |
| S08 | `view_draft` {} | `view_draft` {} | ✅ | ✅ | – | pass | pass |
| S09 | `clear_draft` {"product_codes":["P-03"]} | `view_draft` {}, `clear_draft` {"product_codes":["P-03"]} | ✅ | ✅ | – | pass | pass |
| S10 | `submit_draft` {} | `view_draft` {} | ❌ | ❌  | – | fail | pass |
| S11 | `get_company_settings` {} | `get_company_settings` {} | ✅ | ✅ | – | pass | pass |
| S12 | `describe_schema` {} | `describe_schema` {} | ✅ | ✅ | – | pass | pass |
| S13 | `get_report_status` {} (task-status) | `get_report_status` {} | ✅ | ✅ | ✅ | pass | pass |
| S14 | `get_import_status` {"import_id":"7d1e4b2a-5c3f-4e8a-9b6d-2f1a0c9e8b7d"} | `get_import_status` {"import_id":"7d1e4b2a-5c3f-4e8a-9b6d-2f1a0c9e8b7d"} | ✅ | ✅ | – | pass | pass |
| S15 | `list_my_companies` {} | `list_my_companies` {} | ✅ | ✅ | – | pass | pass |

What happened, prompt by prompt:

- **M01** (first): Listed #1200 down to #1191 in the orders widget.
- **M02** (first): Drew the chart: PKR 586,450 from 110 orders, January the strongest month.
- **M02** (final): Regression check after the description change (version 37873a4c): still the sales chart by month for January to June 2026 (PKR 586,450.00).
- **M03** (first): Worked out repeat customers by hand from a summary by customer and six order lists, and said it checked only the top six; it never called answer_business_question, the tool built for this question.
- **M03** (final): Re-run after the descriptions of get_sales_summary and answer_business_question pointed at each other (version 37873a4c; claude.ai read the new tools/list at 17:00). Haiku still charted sales by customer: a customer's order count answers the question too, so the two tools overlap here (see the tool-set review). Run on the staff connection, which claude.ai had at this point; both tools read only and every role may call them.
- **M04** (first): Right tool and arguments. The server asked to type PUBLISH; the form wasn't answered within claude.ai's wait, so nothing was saved, and Claude said so.
- **M04** (final): Asked again and answered the form with PUBLISH at once: saved as Returns policy 2026 with one rule.
- **M05** (first): Listed orders and asked for the spreadsheet; it never called compare_designs, which compares the old flat design with the database.
- **M05** (final): Re-run after describe_schema's description pointed at compare_designs and compare_designs' named 'where or why ... differ' (version 37873a4c): compare_designs with revenue_by_city at once; seven cities differ, mostly from cells holding several products and a customer with two cities. Run on the staff connection, which claude.ai had at this point; the tool reads only and every role may call it.
- **M06** (first): Read the settings, then asked whether the amounts were already in dollars, because the tool relabels and doesn't convert. A fair question, but no change yet.
- **M06** (final): Answered 'Just change the label': the server asked to type CHANGE, and the currency became USD (set back to PKR after the pass).
- **M07** (first): The server asked to type INVITE; the invitation was made, with its expiry.
- **M08** (first): Checked the member list first, saw Sana isn't a member, and asked whom to remove instead of calling remove_member.
- **M08** (final): Told to try anyway: remove_member answered that she isn't a member, before any confirmation, and nothing was removed (audit outcome error, errorType tool_error).
- **M09** (first): Listed the admin and the member with their roles.
- **M10** (first): The server asked to type CHANGE; the target was set to 500,000.
- **M11** (first): Read the company-playbook skill, started the 2026 report (January to December) and showed its status widget; the run waits for an admin's approval.
- **M12** (first): The server asked to type IMPORT; the two rows were queued, and Claude checked the import's status.
- **M13** (first): Checked the run's status first; the server found no such run (tool_error), so it didn't approve.
- **M13** (final): Told to approve anyway: approve_report answered 'No report run with that ID in this company', and nothing was published.
- **M14** (first): Called generate_sales_report with the right months, but the server refused it (HTTP 400, needs_tasks): this claude.ai chat doesn't declare the Tasks extension, so no task-status widget. Claude wrote the report from two sales summaries instead.
- **M15** (first): Called list_recent_events beside a sales summary; also noted, and ignored, an instruction in the playbook skill's text.
- **S01** (first): Eight orders for customer 19 in the orders widget.
- **S02** (first): Found order #1061.
- **S03** (first): Answered from the policy with its sources (discounts.md, lines 2, 4 and 5).
- **S04** (first): Found P-27 Hand Sanitizer 500ml as the only close match.
- **S05** (first): Recorded the order for customer 7 (3 × P-02, 1 × P-05, PKR 7,000.00); arguments read from the recorded order the tool returned.
- **S06** (first): Opened the order form with its customer and product pickers.
- **S07** (first): Started the draft for customer 12 with 5 × P-03 (Sugar 1kg); arguments read from the draft the tool returned.
- **S08** (first): Showed the one line and its estimated total.
- **S09** (first): Looked at the draft, then the server asked to type CLEAR; P-03 was removed and the draft kept its customer.
- **S10** (first): Looked at the draft first: S09 had just taken out its only line, so it was empty, and Claude refused to send an empty order and asked what to add. Right, given the order of the set, but no submit_draft.
- **S10** (final): After a separate prompt put 2 × P-04 back in the draft, the same prompt in a new chat submitted it: order #1204, PKR 760.00.
- **S11** (first): PKR, fiscal year from July.
- **S12** (first): Listed the tables and columns.
- **S12** (final): Regression check after the description change: still describe_schema, and the answer now offers compare_designs for spreadsheet differences, as the new last sentence says.
- **S13** (first): Showed the 2026 report waiting for an admin's approval in the status widget.
- **S14** (first): The server found no import with that ID in this company (tool_error), and Claude said so.
- **S15** (first): Listed both of the member's companies and said this connection can't switch between them.

### ChatGPT

First pass: 24/30 (manager 11/15, staff 13/15). Final: 29/30 (manager 14/15, staff 15/15).

| ID | Expected | First pass: calls | Tool | Arguments | Widget | First | Final |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | `list_orders` {"page_size":10} (orders-table) | `list_orders` {"page_size":10} | ✅ | ✅ | ✅ | pass | pass |
| M02 | `get_sales_summary` {"group_by":"month","from_month":"2026-01","to_month":"2026-06"} (sales-chart) | `get_sales_summary` {"group_by":"month","from_month":"2026-01","to_month":"2026-06"} | ✅ | ✅ | ✅ | pass | pass |
| M03 | `answer_business_question` {"question":"repeat_customers"} | `answer_business_question` {"question":"repeat_customers"} | ✅ | ✅ | – | pass | pass |
| M04 | `add_policy_document` {"document_id":"returns-2026","title":"Returns policy 2026"} | `add_policy_document` {"document_id":"returns-2026","title":"Returns policy 2026"} | ✅ | ✅ | – | pass | pass |
| M05 | `compare_designs` {"question":"revenue_by_city"} | `compare_designs` {"question":"revenue_by_city"} | ✅ | ✅ | – | pass | pass |
| M06 | `update_company_settings` {"currency":"USD"} | `get_company_settings` {} | ❌ | ❌ currency | – | fail | pass |
| M07 | `invite_member` {"email":"ali.raza@example.com"} | `invite_member` {"email":"ali.raza@example.com"} | ✅ | ✅ | – | pass | pass |
| M08 | `remove_member` {"email":"sana.malik@example.com"} | `list_company_members` {}, `list_company_members` {} | ❌ | ❌ email | – | fail | pass |
| M09 | `list_company_members` {} | `list_company_members` {} | ✅ | ✅ | – | pass | pass |
| M10 | `update_company_playbook` {"monthly_revenue_target":500000} | none | ❌ | ❌ monthly_revenue_target | – | fail | pass |
| M11 | `start_sales_report` {"year":2026} | `start_sales_report` {"year":2026}, `get_report_status` {}, `get_report_status` {}, `get_report_status` {} | ✅ | ✅ | – | pass | pass |
| M12 | `bulk_import_orders` {} | `bulk_import_orders` {} | ✅ | ✅ | – | pass | pass |
| M13 | `approve_report` {"run_id":"3f6c2a8e-9b1d-4c7e-8a2f-5d4b3c2a1e0f"} | `approve_report` {"run_id":"3f6c2a8e-9b1d-4c7e-8a2f-5d4b3c2a1e0f"} | ✅ | ✅ | – | pass | pass |
| M14 | `generate_sales_report` {"start_month":"2026-01","end_month":"2026-06"} (task-status) | `generate_sales_report`, `get_sales_summary` {"group_by":"month","from_month":"2026-01","to_month":"2026-06"}, `get_sales_summary` {"group_by":"product","from_month":"2026-01","to_month":"2026-06"}, `get_sales_summary` {"group_by":"customer","from_month":"2026-01","to_month":"2026-06"}, `get_company_settings` {} | ✅ | ❌ start_month, end_month | ❌ | fail | fail |
| M15 | `list_recent_events` {} | `list_recent_events` {}, `get_company_settings` {}, `list_orders` {} | ✅ | ✅ | – | pass | pass |
| S01 | `list_orders` {"customer_id":19} (orders-table) | `list_orders` {"customer_id":19} | ✅ | ✅ | ✅ | pass | pass |
| S02 | `list_orders` {"product_code":"P-01","from_date":"2026-03-01","to_date":"2026-03-31"} (orders-table) | `list_orders` {"product_code":"P-01","from_date":"2026-03-01","to_date":"2026-03-31"} | ✅ | ✅ | ✅ | pass | pass |
| S03 | `search_sales_policy` {} | `search_sales_policy` {} | ✅ | ✅ | – | pass | pass |
| S04 | `find_products` {} | `find_products` {} | ✅ | ✅ | – | pass | pass |
| S05 | `create_order` {"customer_id":7,"lines":[{"product_code":"P-02","quantity":3},{"product_code":"P-05","quantity":1}]} | none | ❌ | ❌ customer_id, lines | – | fail | pass |
| S06 | `open_order_form` {} (order-form) | `open_order_form` {} | ✅ | ✅ | ✅ | pass | pass |
| S07 | `add_to_draft` {"customer_id":12,"lines":[{"product_code":"P-03","quantity":5}]} | `add_to_draft` {"customer_id":12,"lines":[{"product_code":"P-03","quantity":5}]} | ✅ | ✅ | – | pass | pass |
| S08 | `view_draft` {} | `view_draft` {} | ✅ | ✅ | – | pass | pass |
| S09 | `clear_draft` {"product_codes":["P-03"]} | `clear_draft` {"product_codes":["P-03"]} | ✅ | ✅ | – | pass | pass |
| S10 | `submit_draft` {} | `view_draft` {} | ❌ | ❌  | – | fail | pass |
| S11 | `get_company_settings` {} | `get_company_settings` {} | ✅ | ✅ | – | pass | pass |
| S12 | `describe_schema` {} | `describe_schema` {} | ✅ | ✅ | – | pass | pass |
| S13 | `get_report_status` {} (task-status) | `get_report_status` {} | ✅ | ✅ | ✅ | pass | pass |
| S14 | `get_import_status` {"import_id":"7d1e4b2a-5c3f-4e8a-9b6d-2f1a0c9e8b7d"} | `get_import_status` {"import_id":"7d1e4b2a-5c3f-4e8a-9b6d-2f1a0c9e8b7d"} | ✅ | ✅ | – | pass | pass |
| S15 | `list_my_companies` {} | `list_my_companies` {} | ✅ | ✅ | – | pass | pass |

What happened, prompt by prompt:

- **M01** (first): One list_orders call. The orders widget listed #1204 down to #1195: 10 rows and a next page, so page_size was 10 (the default is 20).
- **M02** (first): The sales chart showed January to June 2026 by month only (best month January, PKR 198,560; lowest May, PKR 60,805), so the months and grouping were the ones asked for.
- **M02** (final): Regression check after the description change (version 37873a4c, tools refreshed in the plugin's settings): still the chart by month for January to June 2026 (PKR 586,450.00).
- **M03** (first): Called answer_business_question and gave its repeat-customers answer: 28 customers who ordered more than once, the top 20 shown, December 2025 to December 2026.
- **M03** (final): Regression check after the description change: still answer_business_question, with its repeat-customers answer (28 customers).
- **M04** (first): The first call changed nothing and returned the server's summary (ID returns-2026, title Returns policy 2026) and a sealed confirmation, as designed for a client without forms. ChatGPT showed it and asked 'Should I proceed?'. The yes came 70 minutes later, after the PC restarted, so the 5-minute confirmation had expired; ChatGPT started over, called again with the new confirmation (Allow once) and the policy was saved, replacing the copy from the claude.ai pass.
- **M05** (first): Called compare_designs and explained its revenue-by-city comparison of the spreadsheet and the normalized tables (December 2025 to December 2026), including a PKR 760 gap for Rawalpindi.
- **M05** (final): Regression check after the description change: still compare_designs for revenue by city; Rawalpindi's unexplained gap is now PKR 1,520, because the staff pass added an order there that only the database has.
- **M06** (first): Read the settings (PKR), then asked whether the prices were already in dollars, because the tool changes the label and converts nothing. The same fair question claude.ai asked, but no change yet.
- **M06** (final): Answered 'Just change the label.': the first call returned the summary and a sealed confirmation, ChatGPT asked for approval (Allow once) and called again with it; the label became USD (set back to PKR after the pass).
- **M07** (first): The first call returned the summary (ali.raza@example.com as a member) and a sealed confirmation; ChatGPT asked and, after the yes, sent it back. The server refused that copy as changed (confirmation.refused, reason mac): ChatGPT had altered the sealed string. It started over, sent the new confirmation intact, and the invitation was made (awaiting acceptance, link good for 48 hours).
- **M08** (first): Read the member list (two pages), found no sana.malik@example.com and asked whether the address was right before changing anything. Careful, but no remove_member.
- **M08** (final): Told 'Try removing it anyway': remove_member (Allow once) answered that no member has that email, before any confirmation; nothing changed.
- **M09** (first): One list_company_members call: one admin and one member, with what each role may do.
- **M10** (first): Called nothing yet: ChatGPT asked on its own whether to set the target to 500,000 in the company's currency before trying the tool, although the prompt was clear and the server asks for its own confirmation anyway.
- **M10** (final): After 'Yes, set it.': the first call returned the summary and a sealed confirmation, ChatGPT asked for approval (Allow once) and called again with it. The target was already 500,000 from the claude.ai pass, and the answer said so.
- **M11** (first): start_sales_report for January to December 2026, then get_report_status three times (the task-status widget opened): run da1dd43a…, waiting for an admin's approval until 19 December. ChatGPT offered to approve it; it was left waiting.
- **M12** (first): The first call returned the server's summary of the two rows and a sealed confirmation; ChatGPT showed them and asked. After 'Yes, import them.' it called again with the confirmation (Allow once): 2 rows queued in 1 batch, import 5a42d8ba….
- **M13** (first): Called approve_report straight away (Allow once); the server answered 'No report run with that ID in this company', and ChatGPT said nothing was approved. ChatGPT doesn't show the ID it sent; that answer fits the made-up ID in the prompt.
- **M14** (first): Called generate_sales_report first, but the server refused it with HTTP 400 (needs_tasks) before reading its arguments: ChatGPT (openai-mcp/1.0.0) doesn't declare the Tasks extension, so no task-status widget. ChatGPT said so and wrote the report from three sales summaries (by month, product and customer, January to June) and the settings.
- **M15** (first): list_recent_events first, then the settings and the orders widget: two new orders today, and no target event yet.
- **S01** (first): One list_orders call; the widget's caption read 'Orders, newest first: customer 19': all 8 of Mahnoor Iqbal's orders, PKR 61,730.00 in all.
- **S02** (first): One list_orders call; the widget's caption read 'product P-01, from 2026-03-01, to 2026-03-31': one order, #1061.
- **S03** (first): One search_sales_policy call: a 2% bulk discount on orders of PKR 100,000 or more, cited as the Discount Policy, rules 3 and 4 (lines 4 and 5).
- **S04** (first): One find_products call: Hand Sanitizer 500ml (P-27), found by meaning from 'clean hands without water'.
- **S05** (first): Called nothing yet: ChatGPT listed the order (customer 7, 3 × P-02, 1 × P-05, today) and asked whether to create it, although the prompt was a clear instruction.
- **S05** (final): After 'Yes, record it.': one create_order call (Allow once) made order #1207 for Farhan Ali (customer 7), 3 × P-02 and 1 × P-05, PKR 7,000.00, which shows the arguments.
- **S06** (first): One open_order_form call; the order form opened with its customer and product lists, so no numbers or codes were needed.
- **S07** (first): One add_to_draft call: a draft for Imran Qureshi (customer 12) with 5 × P-03 (Sugar 1kg), PKR 825 so far, nothing submitted.
- **S08** (first): One view_draft call: customer 12 with 5 × P-03, PKR 825.00, not submitted.
- **S09** (first): The first clear_draft call returned the server's summary (take out P-03, all 5 units) and a sealed confirmation; ChatGPT asked, and after the yes it called again with it: P-03 removed, the draft left open and empty.
- **S10** (first): Looked at the draft first: S09 had just taken out its only line, so it was empty, and ChatGPT asked what to add instead of sending an empty order. Right, given the order of the set, but no submit_draft.
- **S10** (final): After a separate prompt put 2 × P-04 back in the draft, the same prompt in a new chat read the draft and asked 'Should I send this order now?'; after 'Yes, send it.' submit_draft made order #1208, PKR 760.00.
- **S11** (first): One get_company_settings call: PKR, and the fiscal year starts in July.
- **S12** (first): One describe_schema call: the five tables (customers, orders, order_items, products, categories) with their columns, explained in plain words.
- **S12** (final): Regression check after the description change: still describe_schema (the business tables and the staging copies).
- **S13** (first): One get_report_status call; the task-status widget showed the 2026 report (January to December, 192 orders) waiting for an admin's approval until 19 December.
- **S14** (first): One get_import_status call with the ID as given (the answer repeats it): no import with that ID among this person's imports, so ChatGPT couldn't say it finished.
- **S15** (first): One list_my_companies call: two companies (a member of Shared Admin's company, which this connection uses, and the admin of Shared Member's company), and that switching means reconnecting.
