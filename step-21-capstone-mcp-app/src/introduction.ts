// Step 20: what an app is told about this server before it reads any tool. It is sent as `instructions`
// in the answer to server/discover, and to initialize for a 2025-era client.
//
// The chat apps have plans called Free and Pro too, and in the live test a new claude.ai chat took "the
// monthly limit was reached" and "move us to the Pro plan" for Claude's own. So this says whose plan is
// whose. Each app decides whether its model sees it, and on 17 December 2026 claude.ai's didn't: in a new
// chat there, a person still has to name Stockroom (TEST-PLAN.md, section 7).
//
// It asks nobody to upgrade, and where plans may not be shown (src/billing/links.ts) it names none. It stays
// under 512 characters, the part that OpenAI's guide says to make complete on its own.

const WHAT_IT_IS = "Stockroom is a company's own sales system: products, customers, orders, sales policy, reports and a dashboard.";

/** The introduction: with the plans, or with the credits alone where plans may not be shown. */
export function introduction(showsPlans: boolean): string {
  return showsPlans
    ? `${WHAT_IT_IS} Each company in it has a Stockroom plan (Free, Pro or Team) with a number of credits a month. That plan is ` +
        "separate from the chat app's own plan, which can have the same name. When someone asks about their company's plan, " +
        "credits or monthly limit, get_my_plan shows them. Say that the answer is about Stockroom."
    : `${WHAT_IT_IS} Each company in it has a number of credits to use each month, separate from the chat app's own limits. When ` +
        "someone asks about their company's credits or monthly limit, get_my_plan shows them. Say that the answer is about Stockroom.";
}
