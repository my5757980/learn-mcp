# Data Model: Step 15 Events

Step 15 adds two tables to each company database (migration `0019_event_outbox.sql`) and three kinds
of key to each person's `UserState` object. Nothing changes in D1. The threshold is read from the
step 10 playbook (`company_playbooks.monthly_revenue_target`), which is unchanged (research R6).

## Table `event_outbox`: the outbox and the event log

One row per event, written in the transaction that caused it (research R7). Poll and
`list_recent_events` read it. The relay and the consumer move it along.

| Column | Type | Rule |
|---|---|---|
| `org_id` | text | not null; `^[A-Za-z0-9_-]{1,64}$` |
| `seq` | bigint | not null, ≥ 1; the company's next number from `event_sequences` |
| `event_id` | uuid | not null, default `gen_random_uuid()`; the `eventId` clients see |
| `name` | text | `'order.created'` or `'sales.threshold_reached'` |
| `data` | jsonb | a JSON object of at most 2 KB, checked against the event's Zod schema before insert |
| `dedup_key` | text | null for `order.created`; `sales.threshold_reached:<YYYY-MM>:<threshold>` for the threshold event |
| `created_by` | text | not null; the person behind the change (envelope `userId`) |
| `request_id` | text | not null; the request behind it (envelope `requestId`) |
| `occurred_at` | timestamptz | not null, default `now()`; the event's `timestamp` |
| `published_at` | timestamptz | null until the delivery consumer first takes the event |
| `set_aside_at` | timestamptz | null unless delivery gave up |
| `set_aside_reason` | text | at most 200 characters; set exactly when `set_aside_at` is |

**Keys and checks**:

- `PRIMARY KEY (org_id, seq)`. Poll and the fallback page by it.
- `UNIQUE (org_id, event_id)`.
- `UNIQUE (org_id, dedup_key)`. Postgres keeps nulls distinct, so only threshold events are limited:
  one per month and target (FR-011).
- `CHECK ((name = 'sales.threshold_reached') = (dedup_key IS NOT NULL))`.
- `CHECK ((set_aside_at IS NULL) = (set_aside_reason IS NULL))`.
- `CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 2048)`.
- **Indexes**:
  - `(org_id, occurred_at) WHERE published_at IS NULL AND set_aside_at IS NULL`, for the relay.
  - `(org_id, occurred_at)`, for the 30-day purge.

**States** (from the columns):

| State | Columns | Next |
|---|---|---|
| waiting | `published_at` null | the fast path or the relay sends a message; the consumer marks it published |
| published | `published_at` set | deliveries happen per subscriber (the ledger in each `UserState`) |
| set aside | `set_aside_at` set | none; still readable by poll and the fallback |
| deleted | row gone after 30 days | none |

## Table `event_sequences`: each company's counter

| Column | Type | Rule |
|---|---|---|
| `org_id` | text | primary key; the same pattern |
| `last_seq` | bigint | not null, ≥ 1 |

The table is taken with
`INSERT INTO event_sequences (org_id, last_seq) VALUES ($1, 1) ON CONFLICT (org_id) DO UPDATE SET last_seq = event_sequences.last_seq + 1 RETURNING last_seq`.

- The row lock is held until commit, so each company's numbers commit in order.
- The purge never touches this table, so the counter never goes back (research R7, R13).

## Row-level security and grants

Both tables follow the 0016 pattern:

- `ENABLE` and `FORCE ROW LEVEL SECURITY`.
- The `company_rows` policy (`USING` and `WITH CHECK` on `current_setting('app.tenant_id', true)`).
- `REVOKE TRUNCATE … FROM CURRENT_USER`.

**For `stockroom_app`**:

- `event_outbox`:
  - `SELECT` and `INSERT`.
  - `UPDATE (published_at, set_aside_at, set_aside_reason)` only, never the company, the number, the
    ID, the content or who caused it.
  - `DELETE`, limited by a second, **restrictive** policy:
    `CREATE POLICY expired_only ON public.event_outbox AS RESTRICTIVE FOR DELETE USING (occurred_at < now() - interval '30 days')`.
    The app role can remove only events past the window.
- `event_sequences`: `SELECT`, `INSERT` and `UPDATE (last_seq)`.

`test/connector-role.test.ts` and `test/row-level-security.test.ts` gain the two tables.

## What 0019 does, in order

1. Create `event_sequences`, then `event_outbox`, with their checks and indexes.
2. Enable and force the rules; create `company_rows` on both and `expired_only` on `event_outbox`.
3. Revoke `TRUNCATE`; grant as above.
4. It is applied by the existing runner to every tenant database (the shared branch and Saffron's), as
   0016 to 0018 were.

## Keys added to each person's `UserState` (synchronous KV API)

| Key | Value |
|---|---|
| `events:sub:<subscriptionId>` | `{ id, name, arguments: {}, url, secret, previousSecret, previousSecretUntil, createdAt, refreshBefore, verifiedAt, watermark }` |
| `events:delivery:<eventId>:<subscriptionId>` | `{ seq, state: "leased" \| "delivered" \| "failed", webhookId, attempts, leaseUntil, lastError, updatedAt }` |

- **Subscription ID**: `sub_` plus 32 hex characters of SHA-256 over the canonical key (company,
  person, URL, name, arguments). It is the same for the same key, so subscribing twice keeps one
  subscription and refreshes it (FR-018).
- **At most 4 subscriptions per person**. More gives `ResourceExhausted` with `limit: "subscriptions"`
  and `max: 4`.
- **`refreshBefore`**: from `ttlMs`, 24 hours by default, clamped to between 60 seconds and 7 days
  (`ttlMs: null` gets 7 days).
  An expired subscription is skipped and removed when the object next handles a delivery.
- **`secret`**: kept only here. It is never logged and never returned.
- **`previousSecret` and `previousSecretUntil`** (plan.md, "Changed while building"): set for 10
  minutes when a refresh brings a new secret, so deliveries carry both signatures; otherwise null.
- **`watermark`**: the company sequence number up to which every event of this name handed to the
  subscription was acknowledged or given up on. It starts at the newest number when the subscription
  is made. The ledger moves it on (US4): it is never past a delivery still pending. Delivery bodies and
  refresh results carry it as a cursor.
- **Ledger entries**: kept 7 days. A lease lasts 60 seconds. `failed` is final only for a 410 or 413,
  or when the dead-letter consumer gives up; otherwise the next try may claim it again.
- **New object methods**, all taking the person only from the object's own name:
  - `addSubscription`, `removeSubscription`, `clearSubscriptions`;
  - `claimDeliveries(event)`, `recordDelivery(...)`.

## The queue message (`learn-mcp-step-15-events`)

`{ v: 1, envelope: { orgId, userId, requestId }, event_id, continued }`:

- `envelope` is the step 7 tenant envelope of the change behind the event.
- `continued` is 0 for the first message, and 1 to 20 for continuations (research R12).
- There is no payload and no tier. The consumer reads both again.

Contract: contracts/event-delivery.md.

## An event, as clients see it (never stored in this shape)

`{ eventId, name, timestamp, data }` from one row:

- `eventId` = `event_id`; `timestamp` = `occurred_at` in ISO 8601 UTC; `data` as stored.
- A webhook body adds `cursor`: the subscription's safe watermark, never this event's own position
  (plan.md, "Changed while building").

## Validation rules (from the spec)

- **No personal data beyond the customer's name**: `order.created` data is `{ order_id, order_date,
  total, currency, customer_name }`. The name is at most 100 characters, with control characters
  removed (FR-005, FR-007, FR-008).
- **Threshold events**: only for the current UTC month, when the month's revenue is at or above
  `monthly_revenue_target`, and once per month and target (FR-011; research R6).
- **No company or person ID from input**: the company and person always come from the verified token
  or from the envelope (FR-017, FR-020, FR-021).
- **Events are kept 30 days** (FR-023).
