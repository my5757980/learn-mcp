-- 0021_plans.sql: what each company pays for (step 20; specs/step-20-billing-and-distribution/plan.md,
-- decisions 3, 6 and 7; BILLING.md).
--
-- Four tables and one function. The server reads and writes them in the shared database for every
-- company, whatever tier its own rows are on, as it reads public.tenants (migration 0011). Every tenant
-- database gets every migration, so a dedicated database has them too, and they stay empty there.
--
-- plans is the price list. It has no org_id: the same three rows for everyone, changed only by a
-- migration. The other three tables follow the rules of migrations 0010 to 0020: row-level security
-- enabled and forced, one company_rows policy on each, the owner's TRUNCATE revoked, and the connector
-- role given only the columns it needs. It may never change whose row it is, and never delete one.

CREATE TABLE public.plans (
  plan_id text PRIMARY KEY CHECK (plan_id ~ '^[a-z]{1,20}$'),
  -- The order of the plans, the smallest first. Work that began on a plan stops when the company's
  -- plan ranks lower (src/billing/run-time-plan.ts).
  rank integer NOT NULL UNIQUE CHECK (rank >= 0),
  name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]]'),
  monthly_price_cents integer NOT NULL CHECK (monthly_price_cents >= 0),
  -- The credits a company may use in one calendar month, in UTC (src/billing/credits.ts).
  monthly_credits integer NOT NULL CHECK (monthly_credits > 0),
  -- The name Stripe's price is found by. Not Stripe's own price ID, which changes with every Stripe
  -- account and sandbox.
  price_lookup_key text UNIQUE CHECK (price_lookup_key ~ '^[a-z0-9_]{1,100}$'),
  -- A paid plan has a price in Stripe; the free one has none.
  CONSTRAINT plans_price CHECK ((monthly_price_cents > 0) = (price_lookup_key IS NOT NULL))
);

-- Worked out from what Cloudflare, Neon and Stripe charge (BILLING.md, "What a credit costs us").
INSERT INTO public.plans (plan_id, rank, name, monthly_price_cents, monthly_credits, price_lookup_key) VALUES
  ('free', 0, 'Free', 0, 100, NULL),
  ('pro', 1, 'Pro', 2900, 5000, 'stockroom_pro_monthly'),
  ('team', 2, 'Team', 9900, 25000, 'stockroom_team_monthly');

-- The plan each company is on. A company with no row is on the free plan.
CREATE TABLE public.company_plans (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  plan_id text NOT NULL DEFAULT 'free' REFERENCES public.plans (plan_id),
  -- none: never paid. active: paid up. past_due: a payment failed and Stripe is still trying, so the
  -- company keeps its plan. unpaid: Stripe stopped trying, or the subscription is paused, so the company
  -- is on the free plan until it pays. ended: the subscription is over, for good.
  status text NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'active', 'past_due', 'unpaid', 'ended')),
  -- Stripe's own IDs, taken only from signed events. They are no secrets, and hold nobody's name.
  stripe_customer_id text CHECK (stripe_customer_id ~ '^cus_[A-Za-z0-9]{1,250}$'),
  stripe_subscription_id text CHECK (stripe_subscription_id ~ '^sub_[A-Za-z0-9]{1,250}$'),
  -- When a subscription that was cancelled will end. The plan stays until then.
  ends_at timestamptz,
  -- When Stripe made the newest event that was applied. An older event changes nothing.
  last_event_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A paid plan exactly while Stripe says it is paid, or still tries to get it paid.
  CONSTRAINT company_plans_paid CHECK ((plan_id <> 'free') = (status IN ('active', 'past_due'))),
  -- Everything but "never paid" came from an event about a subscription.
  CONSTRAINT company_plans_subscription CHECK (
    (status = 'none') = (stripe_subscription_id IS NULL) AND (status = 'none') = (last_event_at IS NULL)
  )
);

-- The Checkout sessions this server made, each saved against its company before anyone saw its link.
-- This record is how the webhook knows whose payment an event is about (company_for_checkout, below).
CREATE TABLE public.checkout_sessions (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- cs_test_: only test-mode sessions can be recorded at all.
  session_id text NOT NULL UNIQUE CHECK (session_id ~ '^cs_test_[A-Za-z0-9]{1,250}$'),
  plan_id text NOT NULL REFERENCES public.plans (plan_id),
  -- The admin who started it, from their own sign-in.
  created_by text NOT NULL CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- When Stripe closes the payment page by itself.
  expires_at timestamptz NOT NULL,
  -- open: can still be paid. paid: it started subscription_id. closed: replaced by a newer one.
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'paid', 'closed')),
  subscription_id text UNIQUE CHECK (subscription_id ~ '^sub_[A-Za-z0-9]{1,250}$'),
  PRIMARY KEY (org_id, session_id),
  CONSTRAINT checkout_sessions_paid CHECK ((subscription_id IS NOT NULL) = (state = 'paid')),
  -- The free plan is never bought.
  CONSTRAINT checkout_sessions_plan CHECK (plan_id <> 'free')
);

-- The Stripe events already handled for a company. The key handles each event once.
CREATE TABLE public.stripe_events (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  event_id text NOT NULL CHECK (event_id ~ '^evt_[A-Za-z0-9]{1,250}$'),
  type text NOT NULL CHECK (type ~ '^[a-z_.]{1,100}$'),
  -- When Stripe made it, to the second, and when it got here.
  created_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  -- applied: it changed the plan's row. older: it was older than the change already applied. ignored:
  -- about another subscription, an ended one, or a price that isn't one of our plans.
  outcome text NOT NULL CHECK (outcome IN ('applied', 'older', 'ignored')),
  PRIMARY KEY (org_id, event_id)
);

COMMENT ON TABLE public.plans IS
  'The plans Stockroom sells, the same for every company: the name, the monthly price in US cents, the credits a company may use in a calendar month (UTC), their order, and the name Stripe''s price is found by.';
COMMENT ON TABLE public.company_plans IS
  'The plan each company is on, with Stripe''s state of its subscription. A company with no row is on the free plan. Changed only by Stripe''s signed events.';
COMMENT ON TABLE public.checkout_sessions IS
  'The Stripe Checkout sessions the server made for each company: the plan, who started it, when it expires, whether it was paid, and the subscription it started. How a payment is matched to its company.';
COMMENT ON TABLE public.stripe_events IS
  'The Stripe events already handled for each company, with what was done, so each one counts once.';

ALTER TABLE public.company_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.company_plans
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.company_plans FROM CURRENT_USER;

ALTER TABLE public.checkout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.checkout_sessions
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.checkout_sessions FROM CURRENT_USER;

ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_events FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.stripe_events
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.stripe_events FROM CURRENT_USER;

REVOKE TRUNCATE ON public.plans FROM CURRENT_USER;

-- The connector role reads the price list and never changes it.
GRANT SELECT ON public.plans TO stockroom_app;
-- UPDATE on some columns also lets the webhook lock a company's row, so two events take turns.
GRANT SELECT, INSERT ON public.company_plans TO stockroom_app;
GRANT UPDATE (plan_id, status, stripe_customer_id, stripe_subscription_id, ends_at, last_event_at, updated_at)
  ON public.company_plans TO stockroom_app;
GRANT SELECT, INSERT ON public.checkout_sessions TO stockroom_app;
GRANT UPDATE (state, subscription_id) ON public.checkout_sessions TO stockroom_app;
-- A handled event is never changed and never removed.
GRANT SELECT, INSERT ON public.stripe_events TO stockroom_app;

-- The narrow lookup. A webhook arrives with no company: it has to be found from the Checkout session we
-- recorded, and row-level security shows nothing until a company is set. This one function runs with
-- its owner's rights, which see every company's sessions, and gives back only a company's ID: no plan,
-- no person, no list. It takes a Checkout session's ID, or the ID of the subscription that session
-- started (later events name only the subscription). The caller then sets that company, as every other
-- transaction does, before it reads or writes anything.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND (rolbypassrls OR rolsuper)) THEN
    RAISE EXCEPTION 'The role running the migrations must bypass row-level security, or company_for_checkout would find no company.';
  END IF;
END $$;

-- search_path is fixed, and every name is written in full, so nobody can slip another table in.
CREATE FUNCTION public.company_for_checkout(reference text) RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.org_id FROM public.checkout_sessions AS s
  WHERE s.session_id = reference OR s.subscription_id = reference
$$;

COMMENT ON FUNCTION public.company_for_checkout(text) IS
  'The company that a recorded Checkout session (or the subscription it started) belongs to, or NULL. Only Stripe''s webhook calls it, and it returns nothing but the ID.';

REVOKE ALL ON FUNCTION public.company_for_checkout(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_for_checkout(text) TO stockroom_app;
