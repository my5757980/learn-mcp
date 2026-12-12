# Quickstart: Step 15 Events

**Date**: 2026-12-11 | **Plan**: [plan.md](plan.md)

## 1. Set up the copy

1. Copy step 14, following AGENTS.md "Copying a step":
   - skip `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, the
     screenshots and any git-ignored `.env*` file;
   - rename `step-14` to `step-15` everywhere: the Worker, `package.json`, the server name,
     `BETTER_AUTH_URL`, the queue names, the Workflow name and the resource names;
   - set `compatibility_date` to the day of the copy, in UTC;
   - give the step its own test port and test cluster, one above step 14's.
2. `npm install`, then `npm run typecheck`, then the step 14 tests one file at a time. All must pass
   before anything new is added (FR-002).

## 2. Build and test

1. Add the migration `db/migrations/0019_event_outbox.sql` ([data-model.md](data-model.md)). The test
   setup applies every migration to both test databases (the shared one and Saffron's).
2. Add the events queue, its dead-letter queue and the cron to `wrangler.jsonc`, and their names to
   `src/events/queue-names.ts` ([contracts/event-delivery.md](contracts/event-delivery.md)).
3. Build test first, in the order `tasks.md` gives:
   - the pure rules: payloads, cursors, URL and address checks, signatures, subscription IDs;
   - raising events in the transaction;
   - the extension's methods;
   - the consumer, the dead-letter consumer and the relay;
   - the fallback tool;
   - the cross-tenant attempts.
4. One test file at a time, never two runs at once, with free memory checked before each run.
5. **The tests that matter most**:
   - `test/events/raise.test.ts`, in both tiers:
     - an order raises one `order.created` with only the allowed fields;
     - a rolled-back order raises nothing;
     - crossing the target raises one threshold event, and later orders raise no second;
     - a new target or a new month raises one again;
     - an earlier month raises none;
     - two orders crossing at once raise one;
     - a draft submitted raises `order.created`;
     - an import raises only the threshold event.
   - `test/events/poll.test.ts`: `cursor: null` starts from now; events in order; `hasMore`;
     `truncated` for an old cursor; a bad cursor, an unknown name or arguments that aren't `{}` give
     the SEP's errors; `events/stream` gives `-32026`.
   - `test/events/webhook-url.test.ts`: the refused URLs and addresses, from research R10, one per
     rule; a name resolving to a private address is refused; a redirect is not followed.
   - `test/events/subscribe.test.ts`:
     - the handshake against a fake endpoint, then the subscription stored in the caller's object;
     - a wrong echo gives `-32027` `challenge_failed`;
     - a bad secret gives `-32602`;
     - subscribing twice keeps one;
     - the fifth gives `-32025`;
     - unsubscribe removes it, and an unknown key gives `-32023`.
   - `test/events/delivery.test.ts`:
     - a signed POST that a Standard Webhooks verifier accepts;
     - one message handled twice delivers once;
     - a 500 retries, and the retry delivers;
     - a 410 doesn't retry;
     - a removed member gets nothing;
     - an expired subscription is skipped;
     - the dead-letter consumer sets the event aside, and it is still listed.
   - `test/events/relay.test.ts`: a send that failed after commit is delivered by the relay; events
     older than 30 days are deleted, and nothing younger; the app role can't delete a young event.
   - `test/list-recent-events.test.ts`: newest first, the filter, pages, the 30-day window, and
     the same IDs as poll.
   - `test/tenancy/cross-tenant.test.ts`, in both directions and both tiers:
     - subscribers get only their own company's events;
     - poll and the fallback list only the caller's company's events;
     - unsubscribing another company's or another person's subscription gives the not-found answer,
       and changes nothing;
     - a cursor from the other company shows only the caller's events.

## 3. Look before deploying

1. `npm run dev`, then the MCP Inspector on `http://localhost:8787/mcp`, signed in as a made-up member.
   - `create_order`, then `list_recent_events`: `order.created` is listed.
   - As an admin, set `monthly_revenue_target` just above this month's revenue with
     `update_company_playbook`, place an order that crosses it, and list again.
2. The scripted check (`scripts/live-events.mjs`) against the local Worker: poll from now, place an
   order, and poll until the event arrives.

## 4. Live setup (after the learner's one yes)

On the second free Cloudflare account, beside step 14:

1. **Neon**: the branch `step-15` from `step-14` in `learn-mcp-2`, then `npm run db:migrate:all:live`,
   which applies 0019 to every tenant database (Saffron's too, as step 14 set it up).
2. **D1**: `npx wrangler d1 create learn-mcp-step-15-auth`, then the sign-in migrations with `--remote`.
3. **KV and Hyperdrive**: the KV namespace and the two Hyperdrive configurations
   (`npm run db:connector:live`), with query caching off.
4. **The four queues**:
   - `npx wrangler queues create learn-mcp-step-15-order-imports`, and its `-dlq`;
   - `learn-mcp-step-15-events`, and its `-dlq`.
5. **Deploy**: the IDs into `wrangler.jsonc`; `npx wrangler secret put BETTER_AUTH_SECRET`;
   `npm run deploy`. The deploy creates the Workflow and the cron trigger.
6. **Made-up data**: the people and companies, as step 14 did (`db:seed:live`,
   `db:tenant:saffron:live`).
7. **The scripted live check**, through the live `/mcp` with the made-up people's tokens:
   - `server/discover` lists the extension;
   - poll from now, place an order, and the event arrives within 30 seconds (SC-001);
   - set the target and cross it, and the threshold event arrives once;
   - the other company's poll shows neither.

## 5. Check in Claude and ChatGPT (the test plan the README asks for)

1. Run `npx wrangler tail` while checking: every `events/*` call and delivery logs a line.
2. Read the client support matrix in a browser; note what it says for Claude and ChatGPT, with the
   date.
3. **In claude.ai** (no Events support listed):
   - place an order, then ask "what happened in my company today?";
   - the model calls `list_recent_events` and shows `order.created`;
   - as an admin, cross the target and ask again;
   - from the threshold event, the model opens the chart or offers the month's report task (the
     example flow).
   - Save `claude.png`, cropped of anything private, and record the support note.
4. **In ChatGPT** (webhook listed):
   - connect the step and watch the tail for `events/list` and `events/subscribe`;
   - if ChatGPT subscribes: the handshake passes, an order is placed, and the delivery arrives in
     ChatGPT (`event.delivered` in the tail);
   - if it doesn't: the same fallback flow as in claude.ai, and the support note.
   - Save `chatgpt.png`.

## 6. NOTES.md

NOTES.md starts with the live `/mcp` URL, then covers:

- the two events and their content;
- the outbox, the queue and the relay;
- duplicates;
- poll and webhook, and why not push;
- where subscriptions and the threshold record live, and the trade-off;
- the company boundary;
- the fallback tool;
- the example flow;
- each client's support, with the date;
- the live checks;
- the known limits (DNS rebinding, no webhook replay, no `terminated` message, the hourly relay);
- the submission checklist;
- the project defence link;
- the learner's Reflection, last.
