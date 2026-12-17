import type { PlanReader } from "../../src/billing/run-time-plan";
import type { PaidPlanId } from "../../src/billing/store";
import { loadFixturePlan } from "../fixtures/plans";
import { ownerClient } from "./pg";

// Step 20: a test company's plan, changed straight in the shared test database, as its owner. In the
// server only Stripe's signed event changes a plan (test/billing/webhook.test.ts).

/** Puts the company on a paid plan. */
export async function putOnPlan(orgId: string, planId: PaidPlanId): Promise<void> {
  const owner = await ownerClient();
  try {
    await loadFixturePlan(owner, orgId, planId);
  } finally {
    await owner.end();
  }
}

/** Ends the company's paid plan, as the event of a cancelled subscription does: it is on the free plan again. */
export async function endPlan(orgId: string): Promise<void> {
  const owner = await ownerClient();
  try {
    await owner.query("UPDATE public.company_plans SET plan_id = 'free', status = 'ended', ends_at = NULL WHERE org_id = $1", [orgId]);
  } finally {
    await owner.end();
  }
}

/** The usage check's answer when the plan or the counter can't be read, with the reference to quote. */
export const NOT_CHECKED =
  /^Your company's monthly usage couldn't be checked just now, so [a-z_]+ didn't run\. Nothing was changed\. Try again in a few seconds\. \(ref ([0-9a-f-]{36})\)$/;

/** The run-time plan check, for tests about something else: the biggest plan, so no work ever stops for it. */
export const samePlan: PlanReader = async () => "team";
