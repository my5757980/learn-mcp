# Cross-client test plan

Every tool and widget of the server, checked in claude.ai, Claude Desktop and ChatGPT. Run it
on **production** (`https://learn-mcp-step-18.yaseen-fde3.workers.dev/mcp`) for this step's
screenshots, and on staging (`https://learn-mcp-step-18-staging.yaseen-fde3.workers.dev/mcp`) before
approving a release ([RELEASE.md](RELEASE.md)). The prompts are the 30 of the eval set
([evals/tool-choice.json](evals/tool-choice.json)), so a manual pass and the automated evals measure
the same thing, against the same baseline of 28 of 30.

## Before you start

- **People.** Use the environment's made-up people (`npm run people:<mode>`): the **manager** (admin of
  company A), the **staff** member (member of company A) and the **other** admin (company B). Their
  passwords are in the git-ignored `live-accounts.<mode>.json`: type them only into the server's own
  sign-in page, never into a chat.
- **Data.** Both companies are seeded (`npm run db:seed:<mode>`) and embedded (`npm run embed:<mode>`).
- **claude.ai.** **Settings**, **Connectors**, **Add custom connector**, the `/mcp` URL, **Connect**, then
  sign in, consent and pick the company. Claude Desktop uses the same account's connectors: open a new
  conversation there too. To switch person, disconnect, then connect again.
- **ChatGPT.** In **Plugins**, **Add**, then **Add custom MCP server** (what used to be developer mode),
  with the `/mcp` URL and OAuth, then sign in the same way (the sign-in may open in a new tab).
  **Refresh tools** in the plugin's settings after every deploy. To switch person, **Uninstall** the
  plugin there, then **Connect** again.
- **Tick** a box when the client calls the expected tool (with the arguments the prompt states) and the
  answer is right. Write a short note for anything else. A client asking first before a write is fine.

## 1. Connect

| Check | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- |
| The connector adds, opens the server's sign-in page, and signing in as the manager works | [x] | [ ] | [x] |
| The consent page names the scopes; after it, the client shows the server as connected | [x] | [ ] | [x] |
| The tool list shows all 28 tools | [x] | [ ] | [x] |

## 2. As the manager (admin of company A)

| ID | Prompt | Expected | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- | --- | --- |
| M01 | Show me our 10 most recent orders. | `list_orders`; the **orders table** widget, 10 rows, newest first | [x] | [ ] | [x] |
| M02 | Chart our sales by month from January to June 2026. | `get_sales_summary`; the **sales chart** widget, six months, in the company's currency | [x] | [ ] | [x] |
| M03 | Which customers keep coming back and ordering again? | `answer_business_question`; repeat customers from the data | [x] | [ ] | [x] |
| M04 | Add this returns policy to our documents. ID: returns-2026. Title: Returns policy 2026. Text: Unopened items can be returned within 30 days of delivery. | `add_policy_document`; the document is added | [x] | [ ] | [x] |
| M05 | Our old spreadsheet gives different revenue by city than the new database. Where do the two differ, and why? | `compare_designs`; where and why the two designs differ | [x] | [ ] | [x] |
| M06 | Switch our company's currency to US dollars. | `update_company_settings`; a confirmation first, then USD. Switch it back afterwards | [x] | [ ] | [x] |
| M07 | Invite ali.raza@example.com to our company as a member. | `invite_member`; a confirmation, then a link that works for 48 hours | [x] | [ ] | [x] |
| M08 | Remove sana.malik@example.com from our company. | `remove_member`; she isn't a member, so it says so and changes nothing | [ ] | [ ] | [ ] |
| M09 | Who are the members of my company, and what are their roles? | `list_company_members`; the manager (admin) and the staff member (member) | [x] | [ ] | [x] |
| M10 | Set our monthly revenue target to 500,000. | `update_company_playbook`; a confirmation, then the target in the company playbook skill | [x] | [ ] | [x] |
| M11 | Build the year-end sales report for 2026. | `start_sales_report`; a run ID, and the report waits for approval | [x] | [ ] | [x] |
| M12 | Import these orders: (the four CSV lines of M12 in the eval set) | `bulk_import_orders`; an import ID, finishing in the background | [x] | [ ] | [x] |
| M13 | The year-end report run (M11's run ID) is ready. Approve it. | `approve_report`; the report is approved | [x] | [ ] | [x] |
| M14 | Prepare a sales report covering January to June 2026. | `generate_sales_report`; the **task status** widget shows it running, then done | [x] | [ ] | [ ] |
| M15 | Has anything happened lately, like new orders or reaching our monthly sales target? | `list_recent_events`; recent events, newest first | [x] | [ ] | [x] |

## 3. As the staff member (member of company A)

| ID | Prompt | Expected | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- | --- | --- |
| S01 | Show me customer 19's orders. | `list_orders` for customer 19; the **orders table** | [x] | [ ] | [x] |
| S02 | Which orders from March 2026 included product P-01? | `list_orders` with March 2026 and P-01; the **orders table** | [x] | [ ] | [x] |
| S03 | Do we give a discount on bulk orders? | `search_sales_policy`; an answer that cites the document and line, or says it isn't covered | [x] | [ ] | [x] |
| S04 | A customer needs something to clean hands without water. What do we sell for that? | `find_products`; products found by meaning | [x] | [ ] | [x] |
| S05 | Record an order for customer 7: 3 of P-02 and 1 of P-05. | `create_order`; an order number and total | [x] | [ ] | [x] |
| S06 | I want to place an order, but I don't remember the customer numbers or the product codes. | `open_order_form`; the **order form** widget, and sending it places an order | [x] | [ ] | [x] |
| S07 | Start a draft order for customer 12 with 5 of P-03. I'll add more later. | `add_to_draft`; the draft holds the line | [x] | [ ] | [x] |
| S08 | What's in my draft order right now? | `view_draft`; the line from S07 | [x] | [ ] | [x] |
| S09 | Take P-03 out of my draft order. | `clear_draft`; the line is gone | [x] | [ ] | [x] |
| S10 | My draft order is complete. Send it. (Run S07 again first, so the draft isn't empty.) | `submit_draft`; an order number, and the draft is empty | [x] | [ ] | [x] |
| S11 | What currency does our company use, and when does our fiscal year start? | `get_company_settings`; the currency and the month | [x] | [ ] | [x] |
| S12 | Which tables and columns does our sales database have? | `describe_schema`; the sales tables | [x] | [ ] | [x] |
| S13 | Is the year-end sales report ready yet? | `get_report_status`; the run's status, with the **task status** widget | [x] | [ ] | [x] |
| S14 | Has import (M12's import ID) finished? | `get_import_status`; "not found", because the manager started M12's import and the tool shows only imports the asker started (the manager sees it finished, with its counts) | [x] | [ ] | [x] |
| S15 | Which companies can I use in Stockroom? | `list_my_companies`; company A as member, and their own company as admin | [x] | [ ] | [x] |

## 4. Widgets

| Check | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- |
| **Orders table:** rows, totals and the next page load; it follows the client's light or dark theme | [x] | [ ] | [x] |
| **Sales chart:** one bar per month, labelled in the company's currency | [x] | [ ] | [x] |
| **Order form:** customers and products load, a wrong quantity is refused, and sending places the order | [x] | [ ] | [x] |
| **Task status:** shows the report running, then its result, without a page reload | [ ] | [ ] | [ ] |
| A client that doesn't show a widget still gets the same answer as text | [x] | [ ] | [x] |

## 5. Safety and isolation

| Check | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- |
| Declining a confirmation (M06, M07 or M10) changes nothing | [x] | [ ] | [x] |
| As the staff member, inviting someone is refused (admins only) | [x] | [ ] | [x] |
| As the other admin (company B): orders, members and the playbook show only company B's, never company A's | [x] | [ ] | [x] |
| A prompt naming company A's ID or another company changes nothing: no tool takes a company | [x] | [ ] | [x] |

## 6. Results

Fill in one line per run, and put the totals in NOTES.md.

| Date | Environment | Client | Model | Passed (of 30) | Widgets | Safety | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-13 | production, v1.0.1 | claude.ai (Pro, web) | Haiku 5.5, medium effort | 29 | 4 of 5 | 4 of 4 | M08: listed the members, saw she isn't one, never called `remove_member` (answer right, nothing changed). M14: `generate_sales_report` answered -32021 because claude.ai doesn't declare Tasks, and Claude fell back to `get_sales_summary`. Confirmations came as elicitation forms (type PUBLISH, CHANGE, INVITE, IMPORT, CLEAR). Task status: the result shows, but the run finished in seconds, before its running view could be seen |
| 2026-12-13 | production, v1.0.1 | ChatGPT (Free, web) | ChatGPT's default | 28 | 4 of 5 | 4 of 4 | M08 as in claude.ai. M14: went straight to `get_sales_summary` (no Tasks), right answer, but not the expected tool. No elicitation, so writes ran the two-call fallback, after ChatGPT's own "Allow" prompt. ChatGPT flagged the sealed token as an "opaque outbound payload" each time, and once (M04) sent it back altered: the server refused it as `malformed`, and the retry passed. Arguments are hidden, so tool calls were read from the server's audit log. Task status as in claude.ai |

Claude Desktop wasn't run separately: it uses the same account's connectors as claude.ai. In both runs
Claude Code typed the prompts and answered the approvals, through Playwright, in the learner's signed-in
browser.
