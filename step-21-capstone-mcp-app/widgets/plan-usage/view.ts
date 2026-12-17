import { counted, groupDigits } from "../shared/format";

// The plan and usage screen's logic (step 20; BILLING.md). Pure functions, so
// test/widgets/plan-usage.test.tsx checks them in Node. The screen shows what get_my_plan answered and
// works nothing out about money: there is no checkout here, no price to pay and no card.

/** One plan, as get_my_plan gives it. */
export interface PlanShape {
  id: string;
  name: string;
  monthly_price_usd: number;
  monthly_credits: number;
}

/**
 * get_my_plan's structured result: the part the screen reads (test/helpers/screen-types.ts checks it). A
 * server that may not show plans sends the first three alone.
 */
export interface MyPlanView {
  period: string;
  credits: { used: number; limit: number; left: number };
  resets_on: string;
  plan?: PlanShape;
  note?: string | null;
  bigger_plans?: PlanShape[];
  can_upgrade?: boolean;
  plans_page?: string;
}

/** The heading: the plan, or the month alone on a server that shows no plans. */
export function titleOf({ plan, period }: MyPlanView): string {
  return plan === undefined ? `Usage in ${period}` : `${plan.name} plan`;
}

/** The facts under it: the price when there is a plan, then the credits left and the day they start again. */
export function factsOf({ plan, credits, resets_on }: MyPlanView): { label: string; value: string }[] {
  return [
    ...(plan === undefined ? [] : [{ label: "Price", value: priceOf(plan) }]),
    { label: "Credits left", value: groupDigits(String(credits.left)) },
    { label: "They start again on", value: `${resets_on} (UTC)` },
  ];
}

/** The bar. A company that moved to a smaller plan may have used more than its limit, so it is never past full. */
export function barOf({ credits, period }: MyPlanView): { value: number; max: number; label: string } {
  const label = `${groupDigits(String(credits.used))} of ${counted(credits.limit, "credit", "credits")} used in ${period}`;
  return { value: Math.min(credits.used, credits.limit), max: credits.limit, label };
}

/** The bigger plans and who can choose one, or null when there are none to show. */
export function biggerPlansText({ bigger_plans = [], can_upgrade = false }: MyPlanView): string | null {
  if (bigger_plans.length === 0) return null;
  const list = bigger_plans.map((plan) => `${plan.name} (${priceOf(plan)}, ${counted(plan.monthly_credits, "credit", "credits")} a month)`);
  return `Bigger plans: ${list.join(" and ")}. ${can_upgrade ? "Ask in the chat to upgrade, or open the plans page." : "An admin of your company can upgrade."}`;
}

/** What the screen says when nothing is left, or null. */
export function limitText({ credits }: MyPlanView): string | null {
  return credits.left > 0 ? null : "This month's credits are used up. Work that needs credits waits until they start again.";
}

function priceOf({ monthly_price_usd }: PlanShape): string {
  return monthly_price_usd === 0 ? "Free" : `$${groupDigits(String(monthly_price_usd))} a month`;
}
