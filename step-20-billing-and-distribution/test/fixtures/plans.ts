// Step 20: a paid plan for a test company, as Stripe's signed events leave it (src/billing/store.ts): the
// plan, the Checkout session that was paid, and the event that said so.
//
// test/global-setup.ts loads it for the three companies that many test files share, and newSharedCompany
// and newDedicatedCompany (test/helpers/tenancy.ts) for the ones a test makes. On the free plan they would
// run out of credits halfway through a file, and the report tools would ask about the cost first. The
// billing tests make companies with no plan of their own. The event is a day old, so any event a test
// sends is newer. This file imports types only, so it runs in Node (the global setup) and in workerd.
import type { FixtureClient } from "./sales.ts";

/** Stripe's IDs for a test company: made from its name, so no two companies share one. */
export function stripeIds(orgId: string) {
  const name = orgId.replace(/[^A-Za-z0-9]/g, "");
  return { customer: `cus_${name}`, subscription: `sub_${name}`, session: `cs_test_${name}`, event: `evt_${name}` };
}

/** Puts a company on a paid plan, in the shared database. A company that has one already changes to it. */
export async function loadFixturePlan(client: FixtureClient, orgId: string, planId: "pro" | "team" = "team"): Promise<void> {
  const ids = stripeIds(orgId);
  await client.query(
    `INSERT INTO public.company_plans (org_id, plan_id, status, stripe_customer_id, stripe_subscription_id, last_event_at)
     VALUES ($1, $2, 'active', $3, $4, now() - interval '1 day')
     ON CONFLICT (org_id) DO UPDATE SET plan_id = excluded.plan_id, status = 'active', ends_at = NULL`,
    [orgId, planId, ids.customer, ids.subscription],
  );
  await client.query(
    `INSERT INTO public.checkout_sessions (org_id, session_id, plan_id, created_by, created_at, expires_at, state, subscription_id)
     VALUES ($1, $2, $3, 'fixture_admin', now() - interval '25 hours', now() - interval '24 hours', 'paid', $4)
     ON CONFLICT (org_id, session_id) DO NOTHING`,
    [orgId, ids.session, planId, ids.subscription],
  );
  await client.query(
    `INSERT INTO public.stripe_events (org_id, event_id, type, created_at, outcome)
     VALUES ($1, $2, 'checkout.session.completed', now() - interval '1 day', 'applied')
     ON CONFLICT (org_id, event_id) DO NOTHING`,
    [orgId, ids.event],
  );
}
