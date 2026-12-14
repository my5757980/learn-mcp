# Cross-client test plan

Every tool and widget of the server, checked by hand in claude.ai, Claude Desktop and ChatGPT. Run it
on **production** (`https://learn-mcp-step-19.yaseen-fde3.workers.dev/mcp`) for this step's
screenshots and after every release ([RELEASE.md](RELEASE.md); step 19 has no staging). The prompts are the 30 of the eval set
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
| The connector adds, opens the server's sign-in page, and signing in as the manager works | [ ] | [ ] | [ ] |
| The consent page names the scopes; after it, the client shows the server as connected | [ ] | [ ] | [ ] |
| The tool list shows all 28 tools | [ ] | [ ] | [ ] |

## 2. As the manager (admin of company A)

| ID | Prompt | Expected | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- | --- | --- |
| M01 | Show me our 10 most recent orders. | `list_orders`; the **orders table** widget, 10 rows, newest first | [ ] | [ ] | [ ] |
| M02 | Chart our sales by month from January to June 2026. | `get_sales_summary`; the **sales chart** widget, six months, in the company's currency | [ ] | [ ] | [ ] |
| M03 | Which customers keep coming back and ordering again? | `answer_business_question`; repeat customers from the data | [ ] | [ ] | [ ] |
| M04 | Add this returns policy to our documents. ID: returns-2026. Title: Returns policy 2026. Text: Unopened items can be returned within 30 days of delivery. | `add_policy_document`; the document is added | [ ] | [ ] | [ ] |
| M05 | Our old spreadsheet gives different revenue by city than the new database. Where do the two differ, and why? | `compare_designs`; where and why the two designs differ | [ ] | [ ] | [ ] |
| M06 | Switch our company's currency to US dollars. | `update_company_settings`; a confirmation first, then USD. Switch it back afterwards | [ ] | [ ] | [ ] |
| M07 | Invite ali.raza@example.com to our company as a member. | `invite_member`; a confirmation, then a link that works for 48 hours | [ ] | [ ] | [ ] |
| M08 | Remove sana.malik@example.com from our company. | `remove_member`; she isn't a member, so it says so and changes nothing | [ ] | [ ] | [ ] |
| M09 | Who are the members of my company, and what are their roles? | `list_company_members`; the manager (admin) and the staff member (member) | [ ] | [ ] | [ ] |
| M10 | Set our monthly revenue target to 500,000. | `update_company_playbook`; a confirmation, then the target in the company playbook skill | [ ] | [ ] | [ ] |
| M11 | Build the year-end sales report for 2026. | `start_sales_report`; a run ID, and the report waits for approval | [ ] | [ ] | [ ] |
| M12 | Import these orders: (the four CSV lines of M12 in the eval set) | `bulk_import_orders`; an import ID, finishing in the background | [ ] | [ ] | [ ] |
| M13 | The year-end report run (M11's run ID) is ready. Approve it. | `approve_report`; the report is approved | [ ] | [ ] | [ ] |
| M14 | Prepare a sales report covering January to June 2026. | `generate_sales_report`; the **task status** widget shows it running, then done | [ ] | [ ] | [ ] |
| M15 | Has anything happened lately, like new orders or reaching our monthly sales target? | `list_recent_events`; recent events, newest first | [ ] | [ ] | [ ] |

## 3. As the staff member (member of company A)

| ID | Prompt | Expected | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- | --- | --- |
| S01 | Show me customer 19's orders. | `list_orders` for customer 19; the **orders table** | [ ] | [ ] | [ ] |
| S02 | Which orders from March 2026 included product P-01? | `list_orders` with March 2026 and P-01; the **orders table** | [ ] | [ ] | [ ] |
| S03 | Do we give a discount on bulk orders? | `search_sales_policy`; an answer that cites the document and line, or says it isn't covered | [ ] | [ ] | [ ] |
| S04 | A customer needs something to clean hands without water. What do we sell for that? | `find_products`; products found by meaning | [ ] | [ ] | [ ] |
| S05 | Record an order for customer 7: 3 of P-02 and 1 of P-05. | `create_order`; an order number and total | [ ] | [ ] | [ ] |
| S06 | I want to place an order, but I don't remember the customer numbers or the product codes. | `open_order_form`; the **order form** widget, and sending it places an order | [ ] | [ ] | [ ] |
| S07 | Start a draft order for customer 12 with 5 of P-03. I'll add more later. | `add_to_draft`; the draft holds the line | [ ] | [ ] | [ ] |
| S08 | What's in my draft order right now? | `view_draft`; the line from S07 | [ ] | [ ] | [ ] |
| S09 | Take P-03 out of my draft order. | `clear_draft`; the line is gone | [ ] | [ ] | [ ] |
| S10 | My draft order is complete. Send it. (Run S07 again first, so the draft isn't empty.) | `submit_draft`; an order number, and the draft is empty | [ ] | [ ] | [ ] |
| S11 | What currency does our company use, and when does our fiscal year start? | `get_company_settings`; the currency and the month | [ ] | [ ] | [ ] |
| S12 | Which tables and columns does our sales database have? | `describe_schema`; the sales tables | [ ] | [ ] | [ ] |
| S13 | Is the year-end sales report ready yet? | `get_report_status`; the run's status, with the **task status** widget | [ ] | [ ] | [ ] |
| S14 | Has import (M12's import ID) finished? | `get_import_status`; "not found", because the manager started M12's import and the tool shows only imports the asker started (the manager sees it finished, with its counts) | [ ] | [ ] | [ ] |
| S15 | Which companies can I use in Stockroom? | `list_my_companies`; company A as member, and their own company as admin | [ ] | [ ] | [ ] |

## 4. Widgets

| Check | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- |
| **Orders table:** rows, totals and the next page load; it follows the client's light or dark theme | [ ] | [ ] | [ ] |
| **Sales chart:** one bar per month, labelled in the company's currency | [ ] | [ ] | [ ] |
| **Order form:** customers and products load, a wrong quantity is refused, and sending places the order | [ ] | [ ] | [ ] |
| **Task status:** shows the report running, then its result, without a page reload | [ ] | [ ] | [ ] |
| A client that doesn't show a widget still gets the same answer as text | [ ] | [ ] | [ ] |

## 5. Safety and isolation

| Check | claude.ai | Desktop | ChatGPT |
| --- | --- | --- | --- |
| Declining a confirmation (M06, M07 or M10) changes nothing | [ ] | [ ] | [ ] |
| As the staff member, inviting someone is refused (admins only) | [ ] | [ ] | [ ] |
| As the other admin (company B): orders, members and the playbook show only company B's, never company A's | [ ] | [ ] | [ ] |
| A prompt naming company A's ID or another company changes nothing: no tool takes a company | [ ] | [ ] | [ ] |

## 6. Results

Fill in one line per run, and put the totals in NOTES.md.

| Date | Environment | Client | Model | Passed (of 30) | Widgets | Safety | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
