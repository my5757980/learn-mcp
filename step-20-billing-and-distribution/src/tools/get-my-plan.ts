import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { creditsText } from "../billing/credits";
import type { GateEnv } from "../billing/gate";
import { plansPageUrl } from "../billing/links";
import { resetsOn } from "../billing/month";
import { type CompanyPlan, PLAN_IDS, type Plan, listPlans, readCompanyPlan } from "../billing/store";
import type { Usage } from "../billing/usage";
import { companyUsage } from "../billing/usage-client";
import { creditsLeft, priceText, startsAgain, statusText, usageText } from "../billing/words";
import { withSharedDatabase } from "../tenancy/router";
import type { Role, TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { type ToolResult, failedCallResult } from "./results";

// Step 20: the company's plan and its month (spec.md FR-013; BILLING.md). Any member may ask, and asking
// is free, so a company at its limit can still see why. The plan comes from Neon and the count from the
// company's own Durable Object, both as they are now: after a payment this is where the new plan shows,
// because only Stripe's webhook writes it.
//
// Where this deployment may not show plans (UPGRADE_LINKS, src/billing/links.ts), the same tool answers
// with the credits alone: no plan, no price and no link, in its answer or in what it says about itself.

const NAME = "get_my_plan";

// Strict: no arguments at all, so an org_id is refused rather than dropped.
export const GetMyPlanInput = z.strictObject({});

/** One plan, as the price list has it. */
const PlanShape = z.object({
  id: z.enum(PLAN_IDS),
  name: z.string(),
  monthly_price_usd: z.number().describe("US dollars a month. 0 for the free plan."),
  monthly_credits: z.number().int(),
});

/** The month alone: the whole answer where plans may not be shown. */
export const MyUsageOutput = z.object({
  period: z.string().describe("The month that is counted, as YYYY-MM, in UTC."),
  credits: z.object({
    used: z.number().int().describe("What the whole company has used this month."),
    limit: z.number().int().describe("What the company has for the month."),
    left: z.number().int().describe("What is left. Never below 0."),
  }),
  resets_on: z.string().describe("The day the credits start again, as YYYY-MM-DD, in UTC."),
});
type MyUsage = z.infer<typeof MyUsageOutput>;

export const GetMyPlanOutput = MyUsageOutput.extend({
  plan: PlanShape.describe("The company's plan now."),
  note: z.string().nullable().describe("What to know about the subscription, such as a failed payment or the day it ends, or null."),
  bigger_plans: z.array(PlanShape).describe("The plans the company can move up to, smallest first."),
  can_upgrade: z.boolean().describe("True when the person asking is an admin and there is a bigger plan."),
  plans_page: z.string().describe("The page where an admin changes the plan, outside the chat."),
});
type MyPlan = z.infer<typeof GetMyPlanOutput>;

/** Registers `get_my_plan`, for every member, with the plan and usage screen. */
export function registerGetMyPlan(server: McpServer, ctx: TenantContext): void {
  const showsPlans = plansPageUrl(env) !== null;
  const title = showsPlans ? "Plan and usage" : "Usage this month";
  registerAppTool(
    server,
    NAME,
    {
      title,
      description: showsPlans
        ? "Shows this company's plan and how much of the month it has used: the plan and its price, the credits used and " +
          "left, the day they start again, and the bigger plans. Use it when someone asks about their plan, their usage " +
          "or a limit, or whether an upgrade has gone through. Any member can ask, and it costs no credits. To move to a " +
          "bigger plan, use upgrade_plan."
        : "Shows how many of this month's credits the company has used, how many are left, and the day they start again. " +
          "Use it when someone asks about their usage or a limit. Any member can ask, and it costs no credits.",
      inputSchema: GetMyPlanInput,
      outputSchema: showsPlans ? GetMyPlanOutput : MyUsageOutput,
      annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["plan-usage"].uri } },
    },
    async () => myPlan(ctx, env),
  );
}

/** Reads the plan and the month, and answers with both. */
async function myPlan(ctx: TenantContext, planEnv: GateEnv): Promise<ToolResult> {
  try {
    const { current, plans } = await withSharedDatabase(ctx, planEnv, async (db) => ({
      current: await readCompanyPlan(db),
      plans: await listPlans(db),
    }));
    const month = monthOf(current, await companyUsage(ctx, planEnv.COMPANY_USAGE).read());
    const plansUrl = plansPageUrl(planEnv);
    if (plansUrl === null) return { content: [{ type: "text", text: monthText(month) }], structuredContent: month };
    const view = planOf(current, plans, month, ctx.role, plansUrl);
    return { content: [{ type: "text", text: summarize(view, current) }], structuredContent: view };
  } catch (error) {
    return failedCallResult(NAME, ctx, error);
  }
}

const shapeOf = ({ id, name, monthlyPriceCents, monthlyCredits }: Plan) => ({
  id,
  name,
  monthly_price_usd: monthlyPriceCents / 100,
  monthly_credits: monthlyCredits,
});

/** The company's month: what it has used of what its plan gives. */
function monthOf({ plan }: CompanyPlan, usage: Usage): MyUsage {
  const limit = plan.monthlyCredits;
  return {
    period: usage.period,
    credits: { used: usage.used, limit, left: creditsLeft({ used: usage.used, limit }) },
    resets_on: resetsOn(usage.period),
  };
}

/** The month with the plan, and what can be done about it. */
function planOf(current: CompanyPlan, plans: Plan[], month: MyUsage, role: Role, plansUrl: string): MyPlan {
  const bigger = plans.filter((plan) => plan.rank > current.plan.rank);
  return {
    ...month,
    plan: shapeOf(current.plan),
    note: statusText(current),
    bigger_plans: bigger.map(shapeOf),
    can_upgrade: role === "admin" && bigger.length > 0,
    plans_page: plansUrl,
  };
}

const monthText = ({ period, credits }: MyUsage) => `${usageText({ period, ...credits })} ${startsAgain(period)}`;

/** The text: the plan, the month, then the bigger plans and who can choose one. */
function summarize(view: MyPlan, { plan }: CompanyPlan): string {
  const price = plan.monthlyPriceCents === 0 ? "" : `${priceText(plan)}, `;
  const bigger = view.bigger_plans.map(
    (one) => `${one.name} (${priceText({ monthlyPriceCents: Math.round(one.monthly_price_usd * 100) })}, ${creditsText(one.monthly_credits)} a month)`,
  );
  return [
    `Your company is on the ${plan.name} plan: ${price}${creditsText(plan.monthlyCredits)} a month.`,
    ...(view.note === null ? [] : [view.note]),
    monthText(view),
    ...(bigger.length === 0 ? [] : [`Bigger plans: ${bigger.join(" and ")}.`]),
    view.can_upgrade
      ? `An admin, like you, can upgrade with upgrade_plan or on the plans page, outside this chat: ${view.plans_page}`
      : `An admin of the company manages the plan on the plans page, outside this chat: ${view.plans_page}`,
  ].join(" ");
}
