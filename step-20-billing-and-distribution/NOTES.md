# Step 20: Billing and Distribution: Charging for Your Server and Listing It

**Live MCP server (production):** https://learn-mcp-step-20.yaseen-fde4.workers.dev/mcp

Route: FDE Hackathon

Step 20 isn't a milestone, so it has no defence video.

## What was built

Step 20 is a copy of step 19 with plans, monthly limits and payments. It runs on production only, on a
Cloudflare account of its own, with Stripe in test mode. It was released as 1.2.0, then 1.2.1 with the fixes
from a review, and 1.2.2 to 1.2.4 with what the live tests showed ([CHANGELOG.md](./CHANGELOG.md)).

- **Three plans, in Neon** (migration 0021): Free ($0, 100 credits a month), Pro ($29, 5,000) and Team
  ($99, 25,000). [BILLING.md](./BILLING.md) has the cost of a credit and why the paid plans cover what
  Cloudflare, Neon and Stripe charge.
- **A limit on every call.** Each company has one counter, a Durable Object named `org:<orgId>`. Every tool
  is registered through one wrapper, which takes the call's credits before the tool runs and gives them
  back when the tool didn't do its work. At the limit the answer says what is left, the day the credits
  start again and where an admin can upgrade.
- **`get_my_plan`**, free and for any member, with a sixth screen: the plan, the credits used and left,
  and the bigger plans. There is no checkout in it.
- **`upgrade_plan`**, for admins. It asks the client to open a page outside the chat (an elicitation in URL
  mode), or gives the same link as text. The link is signed for one person, one company and one plan, and
  works for 30 minutes.
- **The plans page, `/plans`.** The person signs in there. An admin goes on to Stripe Checkout, or to
  Stripe's customer portal to change or cancel.
- **Stripe's webhook, `/stripe/webhook`.** The only way a plan changes. It checks Stripe's signature, finds
  the company from our own record of the Checkout session, handles each event once and ignores an older
  one.
- **Asking before a costly call.** A report that would use 20% or more of the month asks first, with the
  cost in the question. An import says its cost in the question it already asked. Each yes works once, so a
  call that is sent twice isn't charged twice.
- **Background work stops when the plan shrinks.** A report or an import keeps the plan it began on, and
  stops at its next check if the company is on a smaller one by then.
- **Ready to be listed, apart from what only a real business can add.** [DISTRIBUTION.md](./DISTRIBUTION.md)
  has both directories' checklists, the listing texts, the reviewers' account, and drafts of the privacy
  policy and the terms. `upgradeLinks: "off"` in `environments.ts` keeps the limits and takes plans,
  prices and links out of the chat, as ChatGPT's directory asks.
- **One command for Stripe.** `npm run stripe:setup:production` makes the prices, the customer portal's
  settings and the webhook, gives the Worker its secrets, and sends any event that Stripe couldn't deliver.
- **CI:** [.github/workflows/step-20-tests.yml](../.github/workflows/step-20-tests.yml) runs the typecheck,
  the architecture check, every test and the production build on every push.

## The six billing attacks

They are in `test/billing/`, run on every push, and all pass.

| Test | The attack | What happens |
| --- | --- | --- |
| BT-1 | A member who isn't an admin tries to upgrade the company | Refused by the tool, by the plans page and before a Checkout session is made. No link is given |
| BT-2 | A payment recorded for company A names company B and a bigger plan in its metadata, reference, email and fields | A gets the plan that its own session was made for, and B's row doesn't change |
| BT-3 | The same event arrives twice, then five copies at the same moment | The plan changes once |
| BT-4 | An older event arrives after a newer one | It is saved as older, and changes nothing |
| BT-5 | Twenty calls at once, with ten credits left | Ten answers, ten refusals, and exactly 100 of 100 used |
| BT-6 | The plan is cancelled while an import or a report is queued, between two pages of a report, and while one waits for approval | The work stops at its next check, in the shared database and in a company's own |

A test that can't fail proves nothing, so on 1.2.0 the code that stops each attack was taken out, one attack
at a time, and the attack's test was run again. Every one failed, as it should.

## The live test in Claude and ChatGPT

On 17 December 2026, on production, with Stripe's test cards. Company A (the manager, who is an admin, and a
staff member) used claude.ai on the web with Haiku 5.5. Company B (its own admin) used ChatGPT on the web,
on ChatGPT's Free plan. Both companies started on Stockroom's Free plan. [TEST-PLAN.md](./TEST-PLAN.md),
sections 7 and 8, has every prompt and check. Claude Code typed the prompts, answered the approvals and
filled in Stripe's test card, through Playwright, in the browser where I am signed in to both apps. I
didn't type them myself.

| | claude.ai, company A | ChatGPT, company B |
| --- | --- | --- |
| A costly call asks first | The server's form: 24 of 100 credits, and REPORT to be typed. A no started nothing and cost nothing | The same cost, asked in the chat, then ChatGPT's own **Allow once**. A no cost nothing |
| The limit | A fourth year-end report was refused: 24 needed, 3 left. Later, 100 of 100 used | Refused: 24 needed, 14 left. Later, 100 of 100 used |
| Upgrading from the chat | Claude's own question, "wants to open a URL", then Stripe Checkout in a new tab | A button, **Open secure payment page**, then the same |
| After paying with 4242 4242 4242 4242 | On Pro within 13 seconds | On Pro within 16 seconds |
| `get_my_plan` then | Pro, 100 of 5,000 used, and the search that was refused works | The same, and a year-end report starts without a question, because 24 of 5,000 is little |

Also checked:

- **A whole upgrade in one go**, with a third company on Free (the staff member's own), in claude.ai on
  1.2.3. Claude asked after 32 seconds, the payment was done and our page showed Pro after 100, and Claude
  said "Your company is now on the Pro plan".
- **No payment, no plan.** Going back from Stripe, a declined card (4000 0000 0000 0002) and "I'm done,
  continue" without paying all left company A on Free, and the answer said what was missing.
- **The staff member** was refused: "Only company admins can change the company's plan", with no link.
- **Cancelling** in Stripe's portal kept the paid month, and our page said that the plan ends on 17 January
  2027. Moving to Team from there worked, and took the end date away.
- **The server's log:** seven `stripe.webhook` lines with the outcome `applied`, one for each payment, change
  or cancellation in the three companies, and no errors all day.
- **1.2.4**, the last release, was checked again: both clients connected and answered, and a third company's
  move from Pro to Team reached the server in one event.

## Tenant isolation

- **One company's usage never counts against another's.** The counter is named from the company in the
  verified token, and no tool takes a company. While company A used 100 credits and paid, company B stayed on
  Free with its own 14 used.
- **A payment can't reach another company.** The webhook finds the company only through
  `company_for_checkout`, a database function that returns one company's ID for a session we made. Then it
  sets the tenant with step 6's helper, so row-level security holds it to that company's rows.
- **A link can't be passed on.** It is signed for one person, company and plan, names neither the person nor
  the company, and signs nobody in. The page reads the person's role again before it asks Stripe for
  anything.
- **The live script.** `npm run isolation:production` passed all its cross-tenant checks on 1.2.1, 1.2.2 and
  1.2.4: 28 now, five of them new in this step.

## What is still missing before a submission

Nothing was submitted, and Stockroom is made up. [DISTRIBUTION.md](./DISTRIBUTION.md) lists 13 gaps in the
order to close them. The ones that stop a submission first:

1. A new company gets an empty server: there is no tool or page to add its products and customers.
2. `generate_sales_report` needs the Tasks extension, which neither client has, so it fails there.
3. A domain of our own, instead of `workers.dev`.
4. A real, verified business, which OpenAI asks for, and which Stripe needs before it takes real money.
5. Deleting a person's or a company's data on request, email, and the public pages.

ChatGPT's directory also needs a second server with `upgradeLinks: "off"`, because it allows no plans or
upgrade links in a listed plugin.

## Decisions, deviations and lessons

- **Credits instead of calls.** A year-end report and one product search don't cost the same, so every tool
  has a price in credits. A test fails when a tool has none.
- **Our own page stands between the chat and Stripe.** A link straight to Stripe can't check who opened it.
  Ours signs the person in, reads their role, makes the Checkout session and only then goes on.
- **Stripe without an account.** Stripe doesn't open accounts in Pakistan, so the setup command made a test
  account from my email address. It ends after 7 days, this one on **23 December 2026**. Until then a test
  purchase works. After that everything works except paying, and
  `npm run stripe:setup:production -- --new-sandbox <email>` makes the next one.
- **The price appears in rupees.** Stripe shows the buyer's own currency first. The plan comes from our own
  record of the session, so it was right all the same. I didn't test a payment in dollars.
- **The review of 1.2.0 found nine faults**, all fixed in 1.2.1 before anybody could pay. The worst: the same
  yes, sent twice within five minutes, started and charged a second report.
- **The live test found five more.** The question in the chat can close before the person has paid, so it now
  says to finish anyway. The plans page said "open this page again" when the new plan was already there. A
  finished upgrade was answered in the words for a company that had the plan all along. Connecting could
  fail by chance. And in a new chat, "move us to the Pro plan" made claude.ai think of Claude's own Pro
  plan.
- **Where things run matters.** "Claude couldn't finish connecting", once, because Claude waits 10 seconds for
  its token and the server needed as long. Connecting makes some 25 calls to the sign-in database, one after
  the other. Cloudflare had put that database near me, in Singapore, and Claude's requests arrive in
  Virginia. The traces showed it. Since 1.2.4 the sign-in database and the Worker are in the eastern US,
  beside Neon. Claude gets its token in 0.8 seconds, and the tools answer two to five times faster. The old
  database, `learn-mcp-step-20-auth`, stays as the way back until this step is graded. After that it can go.
- **The new chat isn't solved in claude.ai.** Since 1.2.2 the server introduces itself (MCP's
  `instructions`) and says that its plans are its own. claude.ai doesn't show that to its model: it lists
  the tools' names and the descriptions of the server's skills. So in a new chat there, say "in Stockroom".
  A skill about plans would reach the model, which is worth knowing for the capstone.
- **GitHub had paused the fork's workflows** since 13 December, so 1.2.0 was tested on my computer, in
  batches. I switched them on again on 17 December, and CI has passed for each release since.
- **An address of its own.** The new Cloudflare account had no `workers.dev` name yet, and `cf` has no
  command to choose one, so it was set with one call to Cloudflare's API.
- **An architecture decision worth a record:** plans in Neon, usage in one Durable Object for each company,
  and plan changes only from Stripe's signed event. 📋 Document it with `/sp.adr billing-and-usage-limits`.
- **Not tested:** Claude Desktop, a phone, and anything outside Stripe's test mode. The 30 tool prompts and the
  20 dashboard prompts weren't asked again: step 18's and step 19's passes are the last ones.

## Screenshots

- [claude.png](./claude.png): claude.ai, company A. Left, a search that is refused at the limit, and
  `get_my_plan` with all 100 credits used. Right, the question that opens the payment page (the link's
  signature is covered), and `get_my_plan` on Pro after the test payment.
- [chatgpt.png](./chatgpt.png): ChatGPT, company B. Left, a year-end report refused at the limit, and the
  plan with all 100 credits used. Right, the button to Stripe's page, and `get_my_plan` on Pro afterwards.

## Reflection

- **What I learned:** I learned that a company's plan should change only when Stripe itself confirms the
  payment, never because somebody in the chat says that they have paid.
- **What was hard, and how I got past it:** Claude sometimes couldn't connect, because the sign-in database
  was far away in Singapore. The server's logs showed the reason, and moving it to the US made connecting
  quick.
- **What I will learn next on my own:** Next I will learn how to build a complete MCP app for a client.
