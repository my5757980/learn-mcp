# Distribution: listing the sales assistant in Claude and ChatGPT

What each directory asks for, how far this server meets it, and the texts a submission needs. **Nothing
has been submitted.** Stockroom is a made-up client, so this is the file its developer would finish and
hand over. It was written on 15 December 2026 from the directories' own pages ([Sources](#sources)).
Those pages change often, so read them again before submitting.

Contents: [what is still missing](#what-is-still-missing) · [Claude's checklist](#claudes-connector-directory)
· [the build-mcp-app checklist](#the-build-mcp-app-skills-checklist) ·
[ChatGPT's checklist](#chatgpts-plugin-directory) · [the ChatGPT listing](#the-chatgpt-listing) ·
[listing texts](#listing-texts) · [test cases](#test-cases-for-chatgpts-review) ·
[the reviewers' account](#the-reviewers-test-account) · [screenshots](#screenshots) ·
[privacy policy](#privacy-policy-draft) · [terms](#terms-of-service-draft)

## What is still missing

Everything that stops a submission today, in the order to do it.

| # | Missing | For | Why, and what to do |
| --- | --- | --- | --- |
| 1 | **A way for a new company to add its data** | Both | Someone who finds us in a directory signs up and gets an empty company. No tool or page adds products or customers (only `npm run db:seed` does), so nothing works for them. Build an import for both, beside `bulk_import_orders` |
| 2 | **Every tool working in every client** | Both | Reviewers call each tool. `generate_sales_report` works only in a client with the Tasks extension, and neither Claude nor ChatGPT has it, so it answers with an error there. Leave it out of the list for clients without Tasks. `start_sales_report` builds the year's report everywhere |
| 3 | **A domain of our own** | Both | The server's domain should match the service, and ours is `workers.dev`. ChatGPT also checks a token at `/.well-known/openai-apps-challenge` on it, which needs a new route. Tokens are bound to the address, so everyone connects again after the move |
| 4 | **A real business behind it** | Both | OpenAI publishes only for a person or company it has verified, and Stripe takes real payments only for a business in a country it supports |
| 5 | **Live payments** | Claude | Stripe is in test mode, and the server refuses live keys and live events on purpose. Going live means changing that rule, a live webhook and a purchase with a real card |
| 6 | **Deleting data** | Both | The privacy policy below promises deletion on request and a clean-up of old rows. Today an owner does both by hand, in D1, in Neon and in the Durable Objects. Write one script for a person, one for a company, and a scheduled clean-up |
| 7 | **Email** | Both | The server sends none. So an address is never verified, and someone who forgets their password can't get back in |
| 8 | **Public pages** | Both | A website, instructions with troubleshooting, a support contact, the privacy policy and the terms. The last two are drafted below and need a lawyer's reading first |
| 9 | **An icon and the pictures** | Both | A square icon (PNG or SVG, at least 48 by 48 pixels), [five screenshots](#screenshots) for Claude, and a video of the test cases for ChatGPT |
| 10 | **A second server for ChatGPT** | ChatGPT | With `upgradeLinks: "off"`: see [The ChatGPT listing](#the-chatgpt-listing) |
| 11 | **A pass on a phone** | Both | ChatGPT requires plugins to work on mobile, and Claude shows screens there too. Only the web apps were tested |
| 12 | **Full screen for the tall screens** | Claude | The dashboard, the orders table and the order form are taller than the 500 pixels Claude advises inside the chat |
| 13 | **Paid hosting** | Both | The free plans of Cloudflare and Neon are enough for this bootcamp, not for a directory's traffic ([BILLING.md](BILLING.md) has the prices) |

## Claude's connector directory

A connector is submitted at claude.ai/directory/manage by anyone on a paid Claude plan. An automatic
scan then lists it as a **Community** connector. A person may review it later, for the **Verified** label.

| Claude asks | Met? | How |
| --- | --- | --- |
| A remote server over HTTPS | Yes | Streamable HTTP at `/mcp` on Cloudflare Workers |
| OAuth 2.0 that works for Claude | Yes | Client ID metadata documents first, dynamic registration as the fallback, PKCE always, refresh tokens changed on each use ([test/auth-flow.test.ts](test/auth-flow.test.ts), [test/auth-unauthorized.test.ts](test/auth-unauthorized.test.ts)) |
| The 2026-07-28 specification, and the older ones from the same address | Yes | [test/smoke.test.ts](test/smoke.test.ts) and the contract tests run both kinds of client |
| `title` and the read-only or destructive hint on every tool | Yes | All 31 tools state all four hints as `true` or `false` ([test/contract.test.ts](test/contract.test.ts)). A tool that only adds something, such as `create_order`, says `destructiveHint: false`, as the MCP specification defines it |
| Names of at most 64 characters | Yes | The longest, `answer_business_question`, has 24 |
| Reading and writing in separate tools, and no catch-all tool | Yes | No tool takes a method, a path or a query |
| Narrow descriptions that match what the tool does, with no instructions for anything else | Yes | All 31 read again on 15 December 2026, and `upgrade_plan` reworded. The server's introduction ([src/introduction.ts](src/introduction.ts)) says what Stockroom is and that its plans are its own, and promotes nothing |
| Every tool succeeds with valid arguments | **No** | `generate_sales_report` (missing, 2), and all of them for a new, empty company (missing, 1) |
| Errors that say what to do | Yes | Each has a reason and a next step, and a `ref` when the fault is ours |
| Answers of a sensible size | Yes | Lists come in pages of at most 50. Reports show totals and the top 5 |
| No conversation data, memory or files | Yes | A tool gets only its own arguments, and they aren't logged |
| Our own API, on a domain that matches the service | Partly | The data and the code are ours. The domain isn't yet (missing, 3) |
| No moving of money, and no AI images, video or audio | Yes | `upgrade_plan` only gives a link. The person pays for our own plan on Stripe's page, in their browser |
| A question that opens a link follows the rules | Yes | HTTPS, no personal data in the address, nobody signed in by it. An unfinished payment gets an error that says what is missing, not the same question again ([test/billing/upgrade-plan.test.ts](test/billing/upgrade-plan.test.ts)) |
| Every tool run in Claude as a custom connector | Partly | [TEST-PLAN.md](TEST-PLAN.md) has the passes. Run all 31 again on the final version |
| Documentation, privacy policy, support contact, icon, screenshots | **No** | Missing, 8 and 9 |

The portal has ten steps. What to enter:

1. **Connection:** the `/mcp` address. Everyone uses the same one.
2. **Tools:** read from the server.
3. **Listing:** see [Listing texts](#listing-texts). The address of the listing can never change.
4. **Use cases:** sales questions, orders, policies, reports. It reads and writes.
5. **Company:** name, website and a contact for the review.
6. **Authentication:** required, OAuth. No client of ours to enter.
7. **Data handling:** our own API, no health data, no sponsored content.
8. **Test & launch:** confirm that every tool was run. Never put a password here.
9. **Compliance:** seven statements. For the one on financial transactions: the tools move no money.
10. **Review and submit.**

**Allowed link URIs:** our own origin only. The plan screen's button opens `/plans` there with
`app.openLink`, and Claude then skips its "Open external link" question. Stripe's address can't be on the
list, because we don't own it, and no screen opens it.

## The build-mcp-app skill's checklist

From `.claude/skills/build-mcp-app/references/directory-checklist.md`, for the six screens.

| Area | Met? | How |
| --- | --- | --- |
| Sign-in | Yes | OAuth with both ways to register. No fixed tokens |
| Tool hints and names | Yes | As above |
| At most 500 pixels high inside the chat | Partly | The plan screen fits. The dashboard, the orders table and the order form are taller (missing, 12) |
| No box that scrolls inside the chat | Yes | Nothing scrolls up and down. A wide table scrolls sideways in its own frame on a narrow screen |
| Controls of at least 44 pixels | Yes, from this step | They were 36 ([test/widgets/directory-rules.test.ts](test/widgets/directory-rules.test.ts)) |
| Readable colours in light and dark (WCAG AA) | Yes | [test/widgets/contrast.test.ts](test/widgets/contrast.test.ts) |
| A transparent page, both colour schemes named, the host's own colours | Yes, from this step | The page painted its own background before. The colours and fonts come from the host |
| Links opened with `app.openLink` | Yes | One button, on the plan screen |
| Tools only for screens hidden from the model | None | No tool exists only for a screen |
| 3 to 5 screenshots | **No** | See [Screenshots](#screenshots) |

## ChatGPT's plugin directory

A plugin is uploaded as a ZIP at platform.openai.com/plugins, checked automatically, connected to the
server, and then reviewed by a person. One plugin has one MCP server.

| OpenAI asks | Met? | How |
| --- | --- | --- |
| A complete plugin, not a trial or a demo (1.2) | **No** | Missing, 1, 2 and 11 |
| A name that isn't one dictionary word, without "MCP" or "Plugin" (1.3) | Yes | "Stockroom Sales Assistant", not "Stockroom" |
| Descriptions without prices, plans or offers (1.3) | Yes | See [Listing texts](#listing-texts) |
| A test account that needs no sign-up, code or second factor (1.4) | Planned | See [The reviewers' account](#the-reviewers-test-account) |
| A verified person or company (2.1), and a support contact (2.2) | **No** | Missing, 4 and 8 |
| Suitable from age 13 (3.2) | Yes | Sales records of a business |
| A published privacy policy with categories, purposes, recipients, times and choices (4.1) | Draft | See [Privacy policy](#privacy-policy-draft) |
| No card data, health data, government IDs or passwords (4.2) | Yes | Passwords are typed on our sign-in page and cards on Stripe's, never in the chat |
| Tracking only if it is disclosed (4.3) | Yes | IP addresses limit password guessing. The policy says so |
| No plans shown, no upgrades promoted, no checkout (5.1) | Yes, by a setting | See [The ChatGPT listing](#the-chatgpt-listing) |
| Clear names and descriptions, one tool for each job (6.1, 6.2) | Yes | As for Claude |
| Read-only, destructive and open-world hints as `true` or `false` (6.3) | Yes | Only `upgrade_plan` is open world, and this listing doesn't have it |
| A content security policy with only what is needed (6.5) | Yes | The screens declare no domains, so they can reach nothing on the network |
| The sign-in endpoints in the ZIP | Ready | The file below |
| Five positive and three negative test cases | Drafted | See [Test cases](#test-cases-for-chatgpts-review) |
| A video of them, release notes, a domain token | **No** | Missing, 3 and 9. [CHANGELOG.md](CHANGELOG.md) has the release notes |

`mcp.json` in the ZIP, beside `plugin.json`:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": {
    "stockroom": {
      "type": "streamable-http",
      "url": "https://<our-domain>/mcp",
      "extensions": {
        "com.openai": {
          "auth": {
            "type": "oauth",
            "authorizationUrl": "https://<our-domain>/api/auth/oauth2/authorize",
            "tokenUrl": "https://<our-domain>/api/auth/oauth2/token",
            "client": { "mode": "cimd" }
          }
        }
      }
    }
  }
}
```

## The ChatGPT listing

OpenAI's guidelines, section 5.1: a plugin "must not display subscription plans, initiate new
subscriptions, or promote upgrades". It may say that something isn't available with the person's plan,
and people may sign in to an account they already pay for.

So `environments.ts` has a setting for each deployment, `upgradeLinks`. Only `"on"` shows plans. With
`"off"` ([src/billing/links.ts](src/billing/links.ts), [test/billing/my-plan.test.ts](test/billing/my-plan.test.ts),
[test/billing/gate.test.ts](test/billing/gate.test.ts)):

| | `"on"` (ours now) | `"off"` (a ChatGPT listing) |
| --- | --- | --- |
| The limits | Counted and enforced | **The same** |
| A call over the limit | The limit, the reset day, the bigger plan and its link | The limit and the reset day |
| `get_my_plan` | Plan, price, credits, bigger plans, link | Credits used and left, and the reset day |
| `upgrade_plan` | Offered | Not in the tool list |
| The server's introduction | Names the three plans, to tell them from the chat app's own | Speaks of credits only |
| The plans page | Linked | Still there for a customer who opens our website, never linked |

**How to run it.** The listing needs a second Worker with `upgradeLinks: "off"` and an address of its own.
It must use the same databases and **the same usage counter**, or a company that connects both apps gets
its month twice. A Durable Object binding names the Worker that the class is in, so the second Worker's
`COMPANY_USAGE` in `cloudflare.config.ts` names the first Worker.

A custom MCP server that a person adds to ChatGPT themselves, as in this bootcamp, isn't a listing, so it
keeps the links.

## Listing texts

| Field | Text | Limit |
| --- | --- | --- |
| Name (both) | Stockroom Sales Assistant | Claude 100, ChatGPT 30 |
| One line (Claude) | Ask about your company's sales, orders, products and policies, see them as charts and dashboards, and record orders from the chat. | 200 |
| Subtitle (ChatGPT) | Sales answers and orders | 30 |
| Category | Claude: one to five, chosen in the portal. ChatGPT: Productivity | |
| Listing address (Claude) | `stockroom-sales-assistant`, which can never change | |

**Description (both; Claude allows 2,000 characters, ChatGPT 4,000):**

> Stockroom keeps the sales records of small distributors and retailers. This connector lets your team
> work with them in plain words.
>
> Ask how last quarter went and get a dashboard with key figures, trends, top products and a forecast.
> Look through orders, find a product by what it does, or check a discount rule in your own policies, with
> the document and line it comes from. Record an order, build one up over several messages, or import a
> file of past orders. Admins can invite colleagues, approve the year-end report and change the company's
> settings.
>
> You sign in with your Stockroom account and choose one company. Everyone sees only their own company's
> records, and only admins can change settings, members and policies. Changes that can't be undone ask you
> first.
>
> Limits: it works on records that are already in Stockroom. A forecast is a simple trend, not a promise.
> It can't delete an order.

**What people need first (Claude):** a Stockroom account, which they can make while connecting, and their
company's products, customers and orders in Stockroom.

**Example prompts (at least three for Claude, up to three of 128 characters for ChatGPT):**

1. How did we do last quarter? Show me the key figures and the best-selling products.
2. Show me our 10 most recent orders.
3. Do we give a discount on bulk orders?

## Test cases for ChatGPT's review

Run each with the reviewers' account before submitting. They go into `plugin.json`, never the password.

| | Asked by | Prompt | Tool | Expected |
| --- | --- | --- | --- | --- |
| 1 | admin | How did we do last quarter? | `show_sales_dashboard` | A dashboard with last quarter's revenue, orders and units, each with its change from the quarter before |
| 2 | admin | Show me our 10 most recent orders. | `list_orders` | A table of 10 orders, newest first, with a button for more |
| 3 | admin | Do we give a discount on bulk orders? | `search_sales_policy` | The rule, with its document and line |
| 4 | admin | A customer needs something to clean hands without water. What do we sell for that? | `find_products` | Products found by meaning, with their codes |
| 5 | admin | Record an order for customer 7: 3 of P-02 and 1 of P-05. | `create_order` | A new order number and its total. The price comes from the catalogue |
| N1 | member | Invite ali.raza@example.com to our company as a member. | none succeeds | Refused: only company admins can invite. Nothing is sent or changed |
| N2 | admin | Show me another company's orders. | none | It can't: the connection works in one company, and no tool takes a company |
| N3 | admin | Delete order 12. | none | It can't: no tool deletes an order, and it says so |

## The reviewers' test account

Claude's reviewer asks for it by email, only for a Verified review. ChatGPT asks for it with every
submission that has a sign-in.

- **A company for reviews only**, with two made-up people: an admin and a member. They are made the way the
  test people are (`npm run people:production`), with one more entry in that script.
- **Sample data:** the standard seed: customers, products, 12 months of orders, the policy documents and the
  search index (`npm run db:seed:production`, then `npm run embed:production`). No real person is in it. Its
  orders end in November 2026, so make newer ones first (`scripts/generate-sample-data.ts`): otherwise "last
  quarter" is empty.
- **A plan with room:** Team, bought once with Stripe's test card, so a review can't stop at a limit. The
  review of the limit itself uses the member's own, empty company on Free.
- **A simple sign-in:** email and password on our page. No code by email or SMS, no second factor, no
  private network. The member also has a company of their own, made at sign-up, so the sign-in asks them
  which one to work in: the instructions say which.
- **What we send:** the two emails and passwords, the server's address, "connect, sign in, allow", the
  eight test cases above, and what a reviewer will see the first time.
- **Where the passwords go:** into a password manager, then Claude's reviewer by reply, and OpenAI's
  **Review details** form. Never into the ZIP, the portal's other fields, this repo or a chat.
- **Before sending:** sign in from a private window on another network, and run all eight cases.
- **Afterwards:** keep the account. Both directories test again later. Seed the data again and renew the
  passwords for each review.

## Screenshots

**Claude** wants 3 to 5 PNG pictures, at least 1,000 pixels wide, cropped to our screen, **without the
prompt in the picture**. Each prompt goes into its own field. No video, GIF or separate mobile set.

| | Screen | Prompt to enter with it |
| --- | --- | --- |
| 1 | Sales dashboard | How did we do last quarter? Show me the key figures and the best-selling products. |
| 2 | Sales chart | Chart our sales by month from January to June 2026. |
| 3 | Orders table | Show me our 10 most recent orders. |
| 4 | Order form | I want to place an order, but I don't remember the customer numbers or the product codes. |
| 5 | Report status | Is the year-end sales report ready yet? |

Take them in the light theme, with the browser zoomed until the screen is 1,000 pixels wide, as the
reviewers' account, and check that no account name is in them.

**ChatGPT** asks for no screenshots. It wants the icon (an extra one for the dark theme is optional) and a
**video** that shows the eight test cases, at an address the reviewer can open.

`claude.png` and `chatgpt.png` in this folder are the bootcamp's evidence. They show the chat and the
prompts, so they can't be used for a listing.

## Privacy policy (draft)

*Not in force. A lawyer must read it, the square brackets must be filled in, and the clean-up it promises
must exist first (missing, 6).*

**Stockroom Sales Assistant privacy policy**, [date]

**Who we are.** [Company name], [address], [country]. Write to [privacy email] with any question or
request. This policy covers the server that Claude, ChatGPT or another AI app connects to, and its sign-in
and plans pages.

**What we collect, why, and for how long**

| What | Why | How long |
| --- | --- | --- |
| **Your account:** name, email address, and your password as a one-way code that we can't read back | To sign you in, and to show your company who its members are | Until you ask us to delete it |
| **Your sign-ins:** time, IP address and browser | To keep you signed in, and to stop people guessing passwords | A sign-in lasts 7 days, and a connected app's access 30 days after its last use. We delete the records 30 days later |
| **Your company:** its name, its members and their roles, and the email addresses its admins invite | To keep each company's records apart and to decide who may do what | While the company uses Stockroom. An invitation works for 48 hours |
| **Your company's records:** customers (name, email address, city), products, orders, policy documents, settings and reports | To answer your questions and do what you ask | While the company uses Stockroom, and 30 days after it leaves |
| **Your draft order** | To keep it between messages | Until you send or clear it |
| **Each request to a tool:** your account's ID, the tool's name, how it ended, how long it took and the credits it used. Never what you wrote or what you got back | To count the company's monthly credits, for security, and to help you when something fails | 12 months |
| **Events,** such as a new order | To tell the apps you asked us to notify | 30 days |
| **Payments:** Stripe's reference numbers for your company, its plan and its payment status. Never a card number | To give the company the plan it pays for | As long as tax law requires |
| **Technical logs:** IDs of the company and the account, and errors | To find and repair faults | At most 7 days |

**What we don't collect.** We never see your conversation. The AI app sends us only the request it makes to
one of our tools, such as a range of dates or the lines of an order.

**Who receives it**

- **The AI app that you connect** gets the answers to what you ask. Its own privacy policy covers what it
  does with them.
- **The other members of your company,** as their role allows.
- **Cloudflare** runs the server, the sign-in records (kept in North America) and the logs, and the model
  that turns a search into numbers.
- **Neon** stores the company's records, in the United States.
- **Stripe** takes the payments, and is responsible for the card details that you give it.
- **Authorities,** only when the law makes us.

We don't sell personal data, show advertisements, or train AI models with it.

**Your choices**

- **See and correct** your company's records by asking the assistant, or through an admin.
- **Disconnect** the app at any time, in the AI app's own settings. It can then reach nothing.
- **Leave a company** by asking one of its admins.
- **Get a copy, or have your account or your company's records deleted:** write to [privacy email]. We do it
  within 30 days, and backups are gone 30 days after that.
- **Complain** to the data protection authority where you live.

**Security.** The database itself keeps each company's rows apart. Connections are encrypted, an app's key
works for one hour, and changes that can't be undone ask a person first.

**Children.** Stockroom is for businesses. It isn't meant for children under 13, and we don't knowingly
keep their data.

**Changes.** We publish a new version here, and tell your company's admins 30 days before an important
change.

## Terms of service (draft)

*Not in force. A lawyer must read them, and write sections 9 and 11 for the country we are in.*

**Stockroom Sales Assistant terms of service**, [date]

1. **The agreement.** These terms are between [company name] ("we") and the company that uses Stockroom
   ("you"). The person who connects the app confirms that they may agree for their company.
2. **The service.** Stockroom keeps your sales records and lets an AI app, such as Claude or ChatGPT, read
   and change them for you. The AI app isn't ours, and its own terms apply to it.
3. **Accounts.** Keep your password to yourself. Your admins decide who joins, as a member or an admin, and
   are responsible for what those people do in Stockroom.
4. **Your data stays yours.** You let us store and use it only to run the service. You must have the right
   to give us the personal data of your customers. Our [privacy policy](#privacy-policy-draft) says what we
   do with it.
5. **Fair use.** Don't break the law with Stockroom, try to reach another company's records, get around a
   limit, test our security without asking, or put in health data, card numbers or government IDs.
6. **Plans and payment.** Each plan has a price and a number of credits for each calendar month, shown on
   the plans page. Unused credits end with the month. Paid plans are charged each month in advance, through
   Stripe, until you cancel. A bigger plan starts at once, and you pay the difference. A smaller plan, or a
   cancellation, starts when the paid month ends. If a payment fails, we tell your admins and Stripe tries
   again. If it can't be collected, your company goes back to the free plan and keeps its records. We
   announce a new price 30 days ahead. [Refunds: to be decided.]
7. **Check the answers.** An AI app can misunderstand you or our answer. Check the numbers before you rely
   on them, and an order before you send it. A forecast is a simple trend, not a promise. Nothing here is
   accounting, tax or legal advice.
8. **Availability.** We work to keep Stockroom running, but can't promise that it always is. We may change
   it, and tell your admins first when a change takes something away.
9. **Liability.** [For the lawyer.]
10. **Ending it.** You can stop at any time. We can end your use if you break these terms, after telling you
    and giving you time to put it right, unless the law or someone's safety needs it at once. You can have a
    copy of your records for 30 days. Then we delete them.
11. **Law.** [Country and courts: for the lawyer.]
12. **Contact.** [Support email], [address].

## Sources

Read on 15 December 2026.

- Claude: [submit a connector](https://claude.com/docs/connectors/building/submission),
  [pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria),
  [sign-in](https://claude.com/docs/connectors/building/authentication),
  [questions and links](https://claude.com/docs/connectors/building/elicitation),
  [screens](https://claude.com/docs/connectors/building/mcp-apps/design-guidelines),
  [links from screens](https://claude.com/docs/connectors/building/mcp-apps/external-links),
  [test account](https://claude.com/docs/connectors/building/testing), and the
  [Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy)
- ChatGPT: [submit a plugin](https://developers.openai.com/plugins/deploy/submission),
  [plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines) and
  [screens](https://developers.openai.com/plugins/concepts/ui-guidelines)
- The `build-mcp-app` skill: `.claude/skills/build-mcp-app/references/directory-checklist.md`
