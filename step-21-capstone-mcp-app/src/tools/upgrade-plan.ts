import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { creditsText } from "../billing/credits";
import { plansAddress } from "../billing/links";
import { type CompanyPlan, PAID_PLAN_IDS, PLAN_IDS, type PaidPlanId, type Plan, listPlans, readCompanyPlan } from "../billing/store";
import { paymentsReady } from "../billing/stripe";
import { LINK_MINUTES, upgradeLink } from "../billing/upgrade-link";
import { priceText, statusText } from "../billing/words";
import { answerToOpen, askToOpen } from "../security/confirm";
import { withSharedDatabase } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { errorResult, failedCallResult, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";

// Step 20: an upgrade asked for in the chat (spec.md FR-014 and FR-015; plan.md, decision 5). Admins only.
//
// The tool never asks for a card and never changes a plan. It asks the person to open a page in their own
// browser: in URL mode where the client has it, and otherwise as a link in the text. The page signs them
// in, checks that the link was made for them and that they are still an admin, and goes on to Stripe's
// payment page. Their answer here says only that they agreed to open it, so the tool then reads the plan
// from Neon, where nothing but Stripe's signed webhook writes it. While that still shows the old plan, the
// answer is an error that says what is missing, never the same question again, as Claude's guide for links
// asks (claude.com/docs/connectors/building/elicitation).
//
// It isn't offered at all where this deployment may not link to a payment (src/server.ts).

const NAME = "upgrade_plan";
const TITLE = "Upgrade the plan";

export const UpgradePlanInput = z.strictObject({
  plan: z
    .enum(PAID_PLAN_IDS, { error: "plan must be pro or team" })
    .describe("The plan to move up to: pro or team. get_my_plan gives their prices and credits."),
});

export const UpgradePlanOutput = z.object({
  state: z
    .enum(["open_link", "already_on_plan"])
    .describe(
      "open_link: the person must open `link`. already_on_plan: the company is on this plan now, or on a bigger one, " +
        "also when its payment has just gone through.",
    ),
  current_plan: z.enum(PLAN_IDS).describe("The plan the company is on now."),
  link: z
    .string()
    .nullable()
    .describe(`With open_link: the page to open in a browser. It works for ${LINK_MINUTES} minutes, only for the person who asked.`),
});
type UpgradeState = z.infer<typeof UpgradePlanOutput>;

/** Registers `upgrade_plan`, which only an admin of the caller's company may use. */
export function registerUpgradePlan(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Starts an upgrade of this company to the pro or team plan. Only an admin can. It asks the person to open " +
        "Stripe's payment page in their own browser, where they type the card; the chat never takes card details. The " +
        "plan changes only when Stripe confirms the payment, and get_my_plan shows it from then on. Use it when an " +
        "admin asks to upgrade. Payments are in Stripe's test mode.",
      inputSchema: UpgradePlanInput,
      outputSchema: UpgradePlanOutput,
      // It changes nothing by itself, but it starts a payment, so it isn't read-only. It leads to Stripe,
      // outside this server, so it is open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ plan }, extra) => {
      // Step 11: the change limit first (src/tools/write-limit.ts).
      const refused = await refuseOverLimit(ctx, NAME);
      if (refused) return refused;
      // Refused before any database work. The plans page reads the role again before it asks Stripe.
      if (ctx.role !== "admin") return errorResult(needsAdmin("change the company's plan", ctx.role));
      try {
        return await upgrade(extra, ctx, plan);
      } catch (error) {
        return failedCallResult(NAME, ctx, error);
      }
    },
  );
}

async function upgrade(extra: ServerContext, ctx: TenantContext, planId: PaidPlanId) {
  // The person's answer, when this call brings one. It counts only for this company, person and plan.
  const call = { tool: NAME, args: { plan: planId }, ttlSeconds: LINK_MINUTES * 60 };
  const answer = await answerToOpen(extra, ctx, call);
  if (answer.kind === "refused") return answer.result;
  if (answer.kind === "answer" && answer.action === "decline") {
    return errorResult("Not done: the person chose not to open the payment page, so nothing was started.");
  }

  const { current, plans } = await withSharedDatabase(ctx, env, async (db) => ({ current: await readCompanyPlan(db), plans: await listPlans(db) }));
  const wanted = plans.find((plan) => plan.id === planId);
  if (wanted === undefined) throw new Error(`The plan ${planId} isn't in the price list.`);
  if (current.plan.rank >= wanted.rank) {
    // Only a company below the plan is asked, so with an answer in hand the plan has changed since the question.
    return done("already_on_plan", current, null, planNow(current, wanted, answer.kind === "answer"));
  }

  if (answer.kind === "answer") {
    // A client also sends "cancel" when its own time for the question runs out, and the page can still be
    // open then, with someone paying on it. So neither answer lets the tool say that nothing will be charged.
    const why = answer.action === "accept" ? "Stripe hasn't confirmed a payment" : "the question wasn't answered";
    return errorResult(
      `Nothing has changed yet: ${why}. Once the person has paid on Stripe's page, get_my_plan shows the ${wanted.name} ` +
        `plan within a few seconds. If they closed the page, call ${NAME} again for a new link.`,
    );
  }

  if (!paymentsReady(env)) return errorResult("Payments aren't set up on this server yet, so the plan can't be changed here. Nothing was started.");
  const url = await upgradeLink(env, plansAddress(env), { orgId: ctx.orgId, userId: ctx.userId, planId });
  const message =
    `Move your company to the ${wanted.name} plan: ${priceText(wanted)}, ${creditsText(wanted.monthlyCredits)} a month. ` +
    "This opens Stripe's payment page in your browser, after you sign in to Stockroom there. Your card details stay on Stripe's page.";
  // Claude closes the question by itself, after 90 seconds in some chats, and paying can take longer.
  const noHurry = "If this question closes before you have paid, finish paying all the same: the plan changes once Stripe confirms it.";
  const asked = await askToOpen(extra, ctx, { ...call, message: `${message} ${noHurry}`, url });
  if (asked !== null) return asked;
  // A client that can't open links itself: the same link, as text, on a line of its own so that nothing
  // after it can end up in the address.
  return done(
    "open_link",
    current,
    url,
    `${message}\nGive the person this link to open. It works for ${LINK_MINUTES} minutes, only for them:\n${url}\n` +
      "Nothing has changed yet. After they pay, get_my_plan shows the new plan.",
  );
}

/** An answer that did its work: the state, the plan now, and the same in words. */
function done(state: UpgradeState["state"], { plan }: CompanyPlan, link: string | null, text: string) {
  return { content: [{ type: "text" as const, text }], structuredContent: { state, current_plan: plan.id, link } };
}

/** The plan the company is on: the one it had all along, or the one it has just moved up to. */
function planNow(current: CompanyPlan, wanted: Plan, upgraded: boolean): string {
  const { plan } = current;
  const status = statusText(current);
  const lead = upgraded ? "The upgrade has gone through. Your company is now on" : "Your company is on";
  return [
    `${lead} the ${plan.name} plan: ${creditsText(plan.monthlyCredits)} a month.`,
    ...(status === null ? [] : [status]),
    ...(plan.id === wanted.id ? [] : [`That is bigger than ${wanted.name}. To move to a smaller plan or cancel, open the plans page, outside this chat: ${plansAddress(env)}`]),
  ].join(" ");
}
