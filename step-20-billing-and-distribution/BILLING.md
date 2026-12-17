# Billing: plans, limits and payments

How Stockroom charges for its sales assistant: what a plan holds, how a call is counted, how an admin
upgrades, and what keeps one company's plan apart from another's. Payments are in **Stripe's test mode
only**: no real card works here, and the server refuses a live key and a live event.

The reasons behind the design are in [plan.md](../specs/step-20-billing-and-distribution/plan.md). How
to list the server in Claude's and ChatGPT's directories is in [DISTRIBUTION.md](DISTRIBUTION.md).

## The three plans

They are rows in Neon (`public.plans`, migration 0021), so the price a person sees, the price Stripe is
asked for and the limit the server enforces all come from one place.

| Plan | Price a month | Credits a month | Our worst month | Left after Stripe's fees |
| --- | --- | --- | --- | --- |
| Free | $0 | 100 | $0.22 | -$0.22 |
| Pro | $29 | 5,000 | $11.04 | $16.62 |
| Team | $99 | 25,000 | $19.35 | $75.79 |

A company without a paid plan is on Free. Plans belong to the **company**, never to a person: everyone
in it shares one monthly count.

### What a credit costs us

Prices as read in December 2026: Workers Paid $5 a month, Durable Objects $0.15 per million requests,
Neon Launch $0.106 per compute-hour, Workers AI $0.011 per 1,000 neurons, Stripe 2.9% + $0.30 a payment
and 0.7% for subscriptions.

- **Neon's compute is nearly all of it.** Neon stops a compute after 5 idle minutes, so one call on its
  own keeps the smallest one (0.25 of a unit) awake for 5 minutes: 0.25 × 5/60 × $0.106 = **$0.0022**.
  Everything else in a call, such as the Worker request, the counter and an embedding, is below
  $0.00001.
- **The worst month** takes every credit as a call of its own, each more than 5 minutes after the last.
  100 × $0.0022 = $0.22, and 5,000 × $0.0022 = $11.04. It can never pass the price of a compute that
  doesn't stop at all: 0.25 × 730 hours × $0.106 = **$19.35**.
- **After Stripe's fees** Pro brings $29 − $0.84 − $0.30 − $0.20 = $27.66, and Team $95.14. The last
  column takes our worst month from that.
- **The fixed cost** is Workers Paid, $5 a month for all companies together. One Pro company covers it,
  and the Free companies' $0.22 each.

Companies on the shared tier share one compute, so a real month costs far less. A company with a
database of its own (step 7) keeps a compute of its own busy, so it belongs on Team.

### What a call costs

Credits, not calls, because a year's report and reading one order don't cost the same. `TOOL_CREDITS` in
[src/billing/credits.ts](src/billing/credits.ts) has a line for every tool. A test fails when a tool has
none, and such a tool is refused at run time, so nothing is free by accident.

| Credits | Tools |
| --- | --- |
| 0 | the plan, upgrading, the status of a report or an import, answering a report, company members |
| 1 | a plain read or a change |
| 2 | a search by meaning, a business question, the dashboard |
| 2 a month covered | a sales report: a year is 24 |
| 1 for every 50 lines | a bulk import |

The free tools matter: a company at its limit can still see its plan, upgrade, finish work it has
already paid for, and take someone's access away.

## How a call is counted

Every tool is registered through one wrapper ([src/security/audit.ts](src/security/audit.ts)), so no
tool can skip this:

1. the per-person call limit (step 16);
2. the call's cost, from the tool's name and its checked arguments;
3. the company's plan, read from Neon on every call and never cached, so a change counts from the next
   call;
4. the credits, taken from the company's own counter, or a refusal;
5. the tool;
6. the credits given back if the tool didn't do its work: it failed, was refused, or only asked a
   question;
7. one row in the audit log with what the call cost, so a company's month can be explained line by line.

**The counter** is a Durable Object named `org:<orgId>` ([src/billing/usage.ts](src/billing/usage.ts)).
It takes one call at a time and never waits between reading and saving, so twenty calls at the same
moment can't take the same last credit. A new month (UTC) starts from 0 by itself.

**At the limit** the tool doesn't run. The answer says what the call needed, what is left, the day the
credits start again, and where an admin can upgrade, outside the chat. If the plan or the counter can't
be read, the call is refused too: a limit that lets everything through when it is unsure is no limit.

**Before a costly call** the person is asked. A report that would use 20% or more of the month says what
it uses and what it leaves, and needs a typed word (a form where the client has forms, two calls where
it doesn't; step 16's sealed `requestState` either way). On Free a year's report is 24%, so it asks. On
Pro it is below 1%, so it doesn't. An import always asked; its question now states the cost too. Each yes
counts once: the same confirmed call, sent again, starts nothing and costs nothing.

## Upgrading

Only an admin can. A payment is never inside the chat, and no widget has a checkout.

1. `upgrade_plan` asks the client to open a link (an `input_required` result with a **URL-mode
   elicitation**). A client without URL mode gets the same link as text. The limit message and
   `get_my_plan` have the plain address of the plans page.
2. The link is our own page, `/plans`, not Stripe's. It names only the plan and its expiry, and carries
   a signature made for one person in one company. It works for 30 minutes and signs nobody in.
3. The page signs the person in, checks that the link was made for them, and reads their role again.
4. The server makes the Checkout session and **saves its ID against the company in Neon**. Only then
   does it send the person on to Stripe's page, where they type the card.
5. Stripe tells the webhook. The plan changes there, and nowhere else. Coming back to the plans page, or
   agreeing to open the link, changes nothing.
6. `get_my_plan` shows the new plan, and the next call is counted against it.

**The question in the chat can close first.** Claude takes it away after one to four minutes, and paying can
take longer. The payment page stays open and the plan changes all the same, so the question says that too.

**The price may be shown in rupees.** Stripe shows the buyer's own currency first, with US dollars beside
it (its *Adaptive Pricing*). Either is fine: the plan comes from our record of that page, never from the
amount or the currency.

A company that already pays is sent to **Stripe's customer portal** instead, so it can't end up with two
subscriptions. There, a bigger plan starts at once and Stripe charges the difference. A smaller plan, or
a cancellation, starts when the paid month ends.

**Work that is already running** remembers the plan it began on. An import before it writes, and a
report before each page and before it is published, reads the plan again beside the person's role. If
the company is on a smaller plan by then, the work stops and says why
([src/billing/run-time-plan.ts](src/billing/run-time-plan.ts)).

## The webhook

`POST /stripe/webhook` ([src/billing/webhook.ts](src/billing/webhook.ts)) is the only thing that changes
a plan. Anyone can post to it, so it believes nothing until Stripe's signature over the raw body is
checked.

- **Whose payment?** Only our own record says. One narrow database function, `company_for_checkout`,
  takes a session's or a subscription's ID and returns the company's ID and nothing else. The company is
  then set with the tenant helper, so row-level security holds the webhook to that company's rows.
  Metadata is never read: anyone can write it.
- **Once each.** The event's ID is saved in the same transaction as the change. A repeat changes
  nothing.
- **Never backwards.** An event older than the change already applied is ignored. Stripe's times are
  exact only to the second, so an event from the same second is applied, except that an ended
  subscription stays ended.
- **Test mode only.** A live event is refused.

| Stripe says | The company's plan |
| --- | --- |
| Checkout paid | the plan that session was made for |
| the subscription moved to another price | that price's plan |
| a payment failed (`past_due`) | stays, while Stripe tries the card again |
| the payments failed for good (`unpaid`) | Free, until the card is changed |
| cancelled, with a month still paid for | stays until that month ends |
| the subscription ended | Free |

The answer is for Stripe, which sends an event again unless it gets a 2xx: 200 when there is nothing
left to do, 400 for an unsigned or live event, and 503 only when trying later can help.

## Setting up Stripe

Run these in **your own terminal**, from this folder. No key goes into a chat, a file or a commit.

**With a Stripe account,** open your test account's (your *sandbox*'s) **API keys** page in the dashboard
and reveal the secret key. It starts with `sk_test_`. Then run this, paste the key when it asks (it isn't
shown) and press Enter:

```text
npm run stripe:setup:production
```

**Without one,** for example where Stripe doesn't open accounts yet, run this instead. Stripe's own tool
makes a sandbox from your email address, and its key goes straight on without being shown:

```text
npm run stripe:setup:production -- --new-sandbox <your email>
```

Such a sandbox ends after **7 days**, with everything in it. Until you run the same command again, nobody
can pay, and everything else keeps working. A company that paid in the old sandbox keeps its plan. The new
one doesn't know its payments, so to move to another plan an admin pays anew, and there is nothing left to
cancel.

Either way the script reads the plans from Neon and makes what is missing in Stripe: two monthly prices,
the customer portal's settings and the webhook endpoint. Then it gives the Worker its two secrets, checks
that the server believes what Stripe signs, and sends it every event of the last 30 days that Stripe
couldn't deliver. Running it again is safe. It is how you change the key, and how you put right a payment
that the server never heard of.

To put in one secret by hand instead, for example after rolling the webhook's secret in the dashboard,
use these. Each one asks for the value without showing it:

```text
npx cf workers secrets update STRIPE_SECRET_KEY --worker learn-mcp-step-20 --type secret_text
npx cf workers secrets update STRIPE_WEBHOOK_SECRET --worker learn-mcp-step-20 --type secret_text
```

The endpoint's address is `https://learn-mcp-step-20.yaseen-fde4.workers.dev/stripe/webhook`, and it
needs three events: `checkout.session.completed`, `customer.subscription.updated` and
`customer.subscription.deleted`.

**Until that is done** the server runs with the placeholder `change-me` in both secrets. It counts,
limits and shows the plan, and every way to pay answers that payments aren't set up.

**Trying it.** On Stripe's page, use the test card `4242 4242 4242 4242`, any later date and any CVC.
`4000 0000 0000 0002` is always declined, so the plan must stay as it was.

**Changing a price.** Stripe never changes a price's amount. Add a new lookup key and amount in a
migration, then run the setup again. The companies on the old price keep it, and their plan, until they
switch. The new key must begin like the old one, with `stockroom_pro_` or `stockroom_team_`: that is how
the server knows which plan a price is for.

## Watching it

[OBSERVABILITY.md](OBSERVABILITY.md) has the log lines. The ones to act on:

- `stripe.second_subscription`: two admins paid at the same moment, so the company pays twice. Cancel
  the older subscription in Stripe and give the money back.
- `checkout.failed` with `StripeSetupError`: a price or the portal settings are missing. Run the setup
  again.
- `checkout.paid_unconfirmed`: a company paid more than an hour ago and Stripe's event never arrived, so
  it is still on its old plan. Run the setup again, which sends the lost events.
- `usage.unreachable`: calls are refused because the plan or the counter can't be read.

Why is this company at its limit? As the owner:

```sql
SELECT tool, count(*), sum(credits) FROM public.audit_log
WHERE org_id = '<org id>' AND at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
GROUP BY tool ORDER BY 3 DESC;
```

## What it doesn't do

- **Cards only.** A card is paid or refused at once. A bank payment can fail days after the payment page
  is done, and then the plan would have to be taken back.
- **No refunds or invoices of our own.** Stripe's dashboard and portal have them.
- **Work that fails later keeps its credits.** A report or an import is charged when it starts. If it
  fails in the background the credits aren't given back, because the work was done.
- **A lost answer can cost a call.** If the counter takes the credits and its answer is lost, the call
  is refused and they stay taken. That is at most one call's worth, and the audit log shows it as an
  error.
- **Every company needs the shared database.** The plan is kept there, so a company with its own
  database can't be charged, and so can't call a charged tool, while the shared one is down.
- **A new chat may think of its own plan.** Claude and ChatGPT have plans and limits too, some with the same
  names. In a new chat, say "in Stockroom", or ask in a chat that already uses it.
- **A person can belong to many companies**, each with its own Free plan. Sign-up has no check against
  someone making companies to get more credits.
- **Taxes aren't worked out.** Stripe Tax would be the next thing to switch on before taking real money.
