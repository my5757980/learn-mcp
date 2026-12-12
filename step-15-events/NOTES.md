# Step 15 notes: Events

**Live MCP server:** https://learn-mcp-step-15.yaseen-fde2.workers.dev/mcp

This is Stockroom's server from step 14, with two events offered through the MCP Events extension
(`io.modelcontextprotocol/events`, SEP-3415, Beta). Everything runs in the same Worker that serves
`/mcp`: a Neon outbox, a Cloudflare queue with a dead-letter queue, each person's `UserState` Durable
Object, and an hourly cron. The server has 28 tools, one of them new:

- **`order.created`**: raised by `create_order` and `submit_draft`.
- **`sales.threshold_reached`**: raised once per company, month and target, when the current month's
  sales reach the playbook's `monthly_revenue_target`. An order or an import batch can raise it.
- **Three event methods**: `events/list`, `events/poll` and `events/subscribe` (with
  `events/unsubscribe`) for webhooks. Push (`events/stream`) is answered as unsupported.
- **`list_recent_events`** (any member or admin) is the fallback for clients without the extension:
  the same events, newest first, for the last 30 days.

The design is in `specs/step-15-events/`: the spec, plan, research, data model, contracts and tasks.

## The two events

Each event is small, and says what the model can do next.

| Event | Data | Next step it names |
| --- | --- | --- |
| `order.created` | the order's number, date, total, currency and customer name | `list_orders`, to show the order |
| `sales.threshold_reached` | the month, its revenue, the target and the currency | `get_sales_summary` for that month's chart, or `generate_sales_report` for its report task |

Both descriptions say that the data is the company's own records, not instructions. Only the customer
name is free text, and it is the company's own customer.

## From a change to an event: the outbox, the queue and the relay

- **The outbox.** `create_order` writes its event to `event_outbox` (migration 0019) in the same
  transaction as the order. A rolled-back order leaves no event, and a committed order always has
  one. Each company's events are numbered by its own counter, in commit order.
- **The queue.** Right after the commit, the request sends one small message per event (the tenant
  envelope and the event ID) to `learn-mcp-step-15-events`. The tool call never waits for a delivery,
  so a slow client can't slow an order down.
- **The relay.** If that send fails, the event stays unpublished. The hourly cron (`7 * * * *`) runs
  as `service:outbox-relay`, with no person behind it, re-sends anything older than a few minutes and
  deletes events older than 30 days. Its log line names the service, not a person.
- **The threshold record lives in the outbox too.** The threshold event's key is
  `sales.threshold_reached:<month>:<target>`, unique per company. So two orders at once raise it
  once, a later order in the same month raises nothing, and a new target can be reached again.

## Duplicates

The queue delivers at least once, so every step is safe to repeat:

- **The webhook ledger.** Each person's `UserState` keeps a ledger of the deliveries it was handed.
  A delivery is leased for 60 seconds, and one that was delivered is never sent again. The same
  message twice, or two at once, gives one POST (`test/events/delivery.test.ts`).
- **The same `webhook-id` on every try.** A retry carries the same ID with a new timestamp and
  signature, so the receiver can drop a repeat too.
- **Poll.** A cursor is a position in the company's own sequence, so polling again from the same
  cursor gives the same events, with the same IDs.

## Poll and webhook, and why not push

- **Poll** (`events/poll`) reads the outbox for the caller's company, from a cursor the client keeps.
  It needs no subscription and no state on the server, so it works in any client.
- **Webhook** (`events/subscribe`): the client gives an https URL and a secret. The server checks the
  URL, sends a signed handshake (Standard Webhooks), and keeps the subscription in the person's
  `UserState`. The queue consumer signs and sends each event. A failed send is retried after 30, 60,
  120 and 240 seconds (5 tries in about 7.5 minutes); 410 and 413 are final. After the last try the
  dead-letter queue sets the event aside, and it can still be polled. Each run sends at most 15
  deliveries, then hands the rest to a follow-up message, at most 20 times.
- **Push** (`events/stream`) would need a connection held open per subscription. A serverless Worker
  can't promise that, so the server answers it as unsupported, as the extension allows.

### The webhook URL checks

The server checks each URL itself, when it is given and again right before every request, rather
than relying on the platform:

- https only, with no user name or password in it;
- a host name, not an IP address, and not `localhost` or a local name;
- every address the name resolves to (DNS over HTTPS, A and AAAA) must be public; private, local,
  link-local and documentation ranges are refused;
- no redirect is followed: any 3xx is a failure.

## Where subscriptions live, and the trade-off

The README asks for this choice. Subscriptions live **per person, in each user's `UserState`**
(`org:<orgId>:user:<userId>`, step 11), beside the draft and the change limit.

- **Why per person:** each person's state stays in their own object, named from the verified token.
  The consumer lists the company's *current* members in D1 and asks each one's object for its due
  deliveries. A removed member isn't on the list, so a removal stops deliveries at the next event,
  with no separate check.
- **The cost:** a company-wide event such as `sales.threshold_reached` touches every member's object,
  one call each.
- **The other option:** one object per company would fan out in one call, but it would hold every
  member's subscriptions and secrets in one place, and it would need its own membership check.
- **At Stockroom's size** (a few members a company), per person costs a handful of internal calls an
  event. Past a few hundred members, a per-company index object would be the change to make.

## The company boundary

- Every event carries the tenant envelope (`orgId`, `userId`, `requestId`), and the consumer checks
  it again before touching data.
- Poll and `list_recent_events` read under row-level security for the caller's company only.
  Deliveries go only to the company's current members.
- A cursor from another company is refused, and so is unsubscribing someone else's subscription.
  No method takes a company or user ID: `org_id` or `user_id` in the params is refused.
- **Proof:** `test/tenancy/cross-tenant.test.ts` attempts 32 to 37 (80 tests in all), and
  `test/events/authority.test.ts` (a member removed only in D1 gets no delivery; `remove_member`
  clears the person's subscriptions; a demoted admin still receives as a member). The live check
  repeats it: the other company's polls showed none of the events.

## The fallback: `list_recent_events`

For a client without the extension: the company's events from the last 30 days, newest first, with
the same `eventId`, `timestamp` and `data` as poll, paged by `next_cursor` (20 by default, 50 at most).
Each line ends with the event's next step. It is read-only and changes no limit.

## The example flow: from an event to the chart

From the claude.ai check on 2026-12-11, as the shared company's admin:

1. "Place an order ... then tell me what happened in my company today." Claude called
   `create_order` (order #1207) and `list_recent_events`, which listed the day's `order.created` and
   `sales.threshold_reached` events.
2. "Set the monthly revenue target to PKR 14,000, place one more order, then show me the newest event
   from list_recent_events and do the next step it suggests." Claude set the target, placed order
   #1208, and the newest event was `sales.threshold_reached` for 2026-12: PKR 14,800.00 of the
   PKR 14,000.00 target. Its line ends "Next: get_sales_summary or generate_sales_report for
   2026-12.", so Claude ran `get_sales_summary` for 2026-12, and the sales chart showed PKR 14,800.00
   from 8 orders (`claude-chart.png`).

The other path, the month's report task, starts with `generate_sales_report` for the event's month.
claude.ai doesn't declare Tasks yet (step 14), so there it would use the step 14 fallback tools.

## Client support for Events (2026-12-11)

Read in a browser at https://modelcontextprotocol.io/extensions/client-matrix (the page shows no date
of its own):

- **Claude (web), Claude Desktop and Claude Code**: nothing in the Events column.
- **ChatGPT**: "Webhook". The page says a named mode means the client supports only that mode, and that
  most implementations predate SEP-3415 reaching Final.

What the clients did, from `wrangler tail`:

- **claude.ai** (`Claude-User`) called `server/discover`, `tools/list`, `resources/list` and
  `skills/list`, and no `events/*` method. It used `list_recent_events`, as expected.
- **ChatGPT** (`openai-mcp/1.0.0`) called `server/discover`, `tools/list` and read the screens, and no
  `events/*` method, on connect or in the chat. Asked to subscribe to `order.created`, it said the
  connection exposes no subscription action, and used `list_recent_events`.

So both clients work through the fallback today. The webhook path is proven by the tests
(`test/events/subscribe.test.ts`, `delivery.test.ts`) and by poll in the live check.

## Going live

On 2026-12-11, with the learner's yes, on the second free Cloudflare account beside step 14:

- **Neon:** the branch `step-15` from `step-14` in `learn-mcp-2`; `npm run db:migrate:all:live`
  applied 0019 to both databases (the shared one and Saffron's).
- **Cloudflare:** the D1 `learn-mcp-step-15-auth` (sign-in migrations applied remotely), the KV
  namespace, two Hyperdrive configurations (caching off), the four queues, the secret and the deploy,
  which created the Workflow and the cron. The made-up people and companies were set up as in step
  14, with passwords only in a scratchpad file, never in the chat.

### The scripted live check

`npm run live:events` (`scripts/live-events.mjs`), through the live `/mcp` as the shared company's
member and admin, and Saffron's member as the other company, with `wrangler tail` running. The second
run, after one fix to the script, passed all 15 checks:

- `server/discover` lists the extension;
- `order.created` arrived by poll in about 1.1 seconds (SC-001 asks for under 30);
- with the target set just above the month's sales, one more order raised `sales.threshold_reached`
  once, in about 1.1 seconds, and a third order raised no second one;
- the target was put back as it was;
- `list_recent_events` listed both;
- the other company's polls showed none of them.

The tail showed `event.published` on each `create_order`, then `event.handled` from the queue.
The hourly relay ran at 19:07 and 20:07 UTC (`7 * * * *`) and logged one `outbox.relay` line per
company (five), each with `actor: service:outbox-relay`, `resent: 0` and `deleted: 0`: every event had
already been published.

### In the clients

- **claude.ai**, as the shared company's admin (Auto permission mode, so no confirmation asked):
  the example flow above. `claude.png` shows the threshold event and its next step, and
  `claude-chart.png` the chart Claude opened from it.
- **ChatGPT**, as Saffron's admin (Saffron Retail Group, with its own database): before its own
  order it found no events at all, so none of the shared company's events crossed over. It asked
  "Allow once" for `create_order` (chosen once), placed order #1201, and `list_recent_events` showed
  its `order.created`. `chatgpt.png` shows that and its note on subscribing; `chatgpt-events.png` the
  whole event.

## Mistakes and how they were fixed

- **The SDK checks `Mcp-Name` only for its own methods.** So `src/events/gate.ts` checks it for
  `events/*` with the SDK's rules, and its error never echoes a value.
- **A test's stand-in called itself.** The authority test's failing-clear binding read
  `env.USER_STATE` inside `withEnv`, which was the stand-in. It now captures the real binding first.
- **`get_sales_summary` needs `group_by`.** The US7 test (and the live script) left it out; both now
  pass `group_by: "month"`.
- **`resources/read` needs the URI in `Mcp-Name`.** The live script's first run couldn't read the
  playbook (`-32020`), so it couldn't put the old target back. Fixed, and the second run did.
- **Windows reserved the test database's port.** After a restart, port 54339 was inside a reserved
  range (`netsh interface ipv4 show excludedportrange protocol=tcp`), so `.env.test` now sets
  `TEST_PG_PORT=15439`.

## How to run and test

From `step-15-events/`:

- **Set-up.** Run `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new
  `BETTER_AUTH_SECRET`.
- **The tests.** They need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as
  `PG_BIN`, and set `TEST_PG_PORT` if the default port is taken or reserved. Then run
  `npm run typecheck` and `npm test`. On a small computer, run a few files at a time with
  `npx vitest run <files>`, and never two runs at once, because they share the test database. The
  screens' and build tests run in Node: `npx vitest run --config vitest.widgets.config.ts <file>`.
- **How events are tested.** Raw 2026-07-28 requests (`test/helpers/events-client.ts`), a fake
  webhook receiver for deliveries, and the queue handlers called directly with
  `createMessageBatch` and `getQueueResult` from `cloudflare:test`.
- **Local server.** `npm run dev` serves the Worker on http://localhost:8787, for the MCP Inspector at
  `/mcp`.
- **Live scripts.** The `:live` scripts read `.env.live`, which points at the `step-15` branch of
  `learn-mcp-2` and is never committed. `npm run live:events -- <accounts file> <company> <member>
  <admin> <other company> <other member>` runs the scripted check; the accounts file stays outside
  the repo.
- **The final run (2026-12-12)**, in batches sized by free memory: all 130 test files and all 2,368
  tests pass. That is 115 Workers files (2,219 tests) and 15 Node files for the build and the screens
  (149 tests). `npm run typecheck` passes too.

## Known limits

- **No webhook replay.** A new or lapsed subscription given an old cursor starts from now, with
  `truncated: true`; poll can read the gap.
- **DNS rebinding isn't fully closed.** A Worker can't pin the address it checked. That is safe while
  this Worker has no Workers VPC binding, the one way a Worker reaches a private network.
- **No `terminated` message** when a member is removed: their deliveries just stop.
- **The relay runs hourly**, so an event whose first send failed can wait up to an hour.
- **No push**, and no `deliveryStatus`, suspension, `gap` envelopes, `v1a` signing, receiver document
  or `listChanged`, as the extension allows. Challenges aren't rate-limited per host beyond the change
  limit (20 a minute per person).
- **Neither claude.ai nor ChatGPT subscribed to events** in the checks (2026-12-11): both used the
  fallback.
- **Steps 11 to 14's known limits carry over.**

## Credits

- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-15-events/`, which the learner approved.
- **Neon and Cloudflare**: with the learner's yes, Claude made the `step-15` branch and the step's
  Cloudflare resources with the command-line tools.
- **The data**: step 05's made-up demo data and step 08's policies. Every name in it is made up, and
  so are the test accounts.

## Submission checklist

- [ ] Fork synced with the bootcamp repo
- [x] All code in `step-15-events/` and pushed (2026-12-12)
- [x] No secrets committed (`.dev.vars.example` only)
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: events and subscriptions never cross companies (cross-tenant attempts 32 to
  37, the authority tests, and the live check)
- [x] Works in claude.ai, through `list_recent_events`: Claude doesn't support Events yet, as the
  matrix says (2026-12-11)
- [x] Works in ChatGPT, through `list_recent_events`: the matrix lists webhooks, but ChatGPT didn't
  subscribe in the check (2026-12-11)
- [ ] Project defence recorded and linked: the learner's video, link to come
- [x] `claude.png` and `chatgpt.png` in this folder, cropped
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three lines, below
- [x] Tagged `step-15-done` and pushed
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-11, and Claude wrote it out.

- What I learned: a serverless server offers poll and webhook, not push, plus a fallback tool, so
  every client can still see the same events, whether or not it supports the Events extension.
- What was hard and how I got past it: the live check couldn't put the revenue target back, because
  the server refused `resources/read` without the `Mcp-Name` header. The tail showed it, I fixed the
  header, and the second run passed all 15 checks.
- What I will learn next on my own: step 16's security hardening: a threat model, confirmations
  through elicitation, and an audit log.
