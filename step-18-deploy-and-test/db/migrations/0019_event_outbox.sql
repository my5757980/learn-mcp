-- 0019_event_outbox.sql: events (step 15; specs/step-15-events/data-model.md, research R7 and R13,
-- contracts/events-extension.md).
--
-- A new order, and a month's sales reaching the company's target, become events that clients poll or
-- have sent to a webhook. Each event is saved in the transaction that caused it, as a row of
-- event_outbox, so an event exists exactly when its change was saved (research R7). The same table is
-- the event log that events/poll reads. event_sequences numbers each company's events 1, 2, 3 and so
-- on; its row stays locked until commit, so the numbers commit in order and a reader that has seen
-- number N has seen every event before it. Events are kept for 30 days, and the counter never goes back.
--
-- Every tenant database gets every migration, so a dedicated company's events live in its own
-- database, beside its orders.
--
-- The same rules as 0016 and 0017: row-level security enabled and forced, one company_rows policy on
-- each table, and the owner's TRUNCATE revoked. The connector role may read and add events, mark them
-- taken by delivery or set aside, and remove only events past the 30 days, which a second,
-- restrictive policy enforces. It may never change an event's company, number, ID, name, content, or
-- the person and request behind it.

-- 1. The tables, with their checks and indexes.
CREATE TABLE public.event_sequences (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The last number given out in the company. Its first event is number 1.
  last_seq bigint NOT NULL CHECK (last_seq >= 1)
);

CREATE TABLE public.event_outbox (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The event's number in its company, from event_sequences. Cursors and the fallback page by it.
  seq bigint NOT NULL CHECK (seq >= 1),
  -- The eventId clients see.
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name IN ('order.created', 'sales.threshold_reached')),
  -- The event's content, checked against its Zod schema before it is saved (src/events/catalog.ts).
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 2048),
  -- sales.threshold_reached:<YYYY-MM>:<target> for the threshold event, so it is raised once per
  -- month and target; null for order.created, and nulls never clash.
  dedup_key text,
  -- The person and the request behind the change that raised the event.
  created_by text NOT NULL,
  request_id text NOT NULL,
  -- The event's timestamp.
  occurred_at timestamptz NOT NULL DEFAULT now(),
  -- When the delivery consumer first took the event.
  published_at timestamptz,
  -- When delivery gave up on the event, and why. It can still be polled.
  set_aside_at timestamptz,
  set_aside_reason text CHECK (char_length(set_aside_reason) <= 200),
  PRIMARY KEY (org_id, seq),
  UNIQUE (org_id, event_id),
  UNIQUE (org_id, dedup_key),
  -- A key exactly for the threshold event.
  CONSTRAINT event_outbox_dedup CHECK ((name = 'sales.threshold_reached') = (dedup_key IS NOT NULL)),
  -- A reason exactly when delivery gave up.
  CONSTRAINT event_outbox_set_aside CHECK ((set_aside_at IS NULL) = (set_aside_reason IS NULL))
);

-- The relay's search for events no message was sent for.
CREATE INDEX event_outbox_waiting ON public.event_outbox (org_id, occurred_at)
  WHERE published_at IS NULL AND set_aside_at IS NULL;

-- The hourly purge of events past the 30 days.
CREATE INDEX event_outbox_by_time ON public.event_outbox (org_id, occurred_at);

COMMENT ON TABLE public.event_sequences IS
  'The last event number given out in each company, so its events are numbered 1, 2, 3 in the order they were saved. It never goes back, even when old events are removed.';
COMMENT ON TABLE public.event_outbox IS
  'Each event raised in the company in the last 30 days: its number in the company, its ID, its name (order.created or sales.threshold_reached), its content, the key that raises a monthly target event once, the person and request that caused it, when it happened, when delivery took it, and when and why delivery gave up.';

-- 2. The rules: the company's own rows only, and on event_outbox a second, restrictive policy that
-- lets a delete remove only events past the 30 days.
ALTER TABLE public.event_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_sequences FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.event_sequences
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.event_outbox
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY expired_only ON public.event_outbox AS RESTRICTIVE
  FOR DELETE TO PUBLIC
  USING (occurred_at < now() - interval '30 days');

-- 3. No TRUNCATE for the owner, which row-level security doesn't cover, and the connector role's rights.
-- UPDATE on last_seq is what INSERT … ON CONFLICT DO UPDATE needs to take the next number.
REVOKE TRUNCATE ON public.event_sequences FROM CURRENT_USER;
REVOKE TRUNCATE ON public.event_outbox FROM CURRENT_USER;

GRANT SELECT, INSERT ON public.event_sequences TO stockroom_app;
GRANT UPDATE (last_seq) ON public.event_sequences TO stockroom_app;
GRANT SELECT, INSERT, DELETE ON public.event_outbox TO stockroom_app;
GRANT UPDATE (published_at, set_aside_at, set_aside_reason) ON public.event_outbox TO stockroom_app;
