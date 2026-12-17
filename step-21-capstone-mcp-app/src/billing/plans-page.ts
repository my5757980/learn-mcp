// Step 20: the plans page, /plans (spec.md US4, FR-008 and FR-013; plan.md, decision 5). A browser page
// with a session cookie, in the look of the sign-in pages (src/auth/pages.ts): no scripts, every value
// escaped, and the same security headers. It never asks for a card: a button here leads to Stripe's page.
// What each button does is in src/billing/plans-routes.ts.

import { errorLine, escapeHtml, layout } from "../auth/pages";
import type { Role } from "../tenant";
import { creditsText } from "./credits";
import { PLANS_PATH } from "./links";
import type { CompanyPlan, Plan } from "./store";
import type { Usage } from "./usage";
import { priceText, startsAgain, statusText, usageText } from "./words";

/** The page's other addresses. Each takes only a form sent from the page itself. */
export const PLANS_CHECKOUT_PATH = `${PLANS_PATH}/checkout`;
export const PLANS_MANAGE_PATH = `${PLANS_PATH}/manage`;
export const PLANS_SIGN_IN_PATH = `${PLANS_PATH}/sign-in`;
export const PLANS_SIGN_OUT_PATH = `${PLANS_PATH}/sign-out`;

/** One of the signed-in person's companies, with its plan and its month. */
export interface CompanySection {
  orgId: string;
  name: string;
  role: Role;
  current: CompanyPlan;
  usage: Usage;
}

/** What the page shows. `notice` is good news or a hint, `error` is why the last thing didn't happen. */
export interface PlansView {
  email: string;
  plans: Plan[];
  companies: CompanySection[];
  notice?: string;
  error?: string;
}

const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;

/**
 * For a visitor with no session. `link` is the signed part of a link from the chat, carried through the
 * sign-in so the person comes back to it. It names no company and no price: the visitor hasn't shown yet
 * who they are.
 */
export function renderPlansSignIn(options: { link: string; error?: string }): string {
  return layout(
    "Plans and usage",
    `<h1>Sign in to see your company's plan</h1>
${errorLine(options.error)}
<p>Use the account you connected to Stockroom in Claude or ChatGPT.</p>
<form method="post" action="${PLANS_SIGN_IN_PATH}">
${hidden("link", options.link)}
<label>Email address <input type="email" name="email" autocomplete="username" required></label>
<label>Password <input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit">Sign in</button>
</form>`,
  );
}

/** For a signed-in person: each of their companies, its plan and its month, and what an admin may do. */
export function renderPlans(view: PlansView): string {
  const companies = view.companies.map((company) => section(company, view.plans)).join("\n");
  return layout(
    "Plans and usage",
    `<h1>Plans and usage</h1>
${errorLine(view.error)}
${view.notice === undefined ? "" : `<p role="status">${escapeHtml(view.notice)}</p>`}
${companies === "" ? "<p>Your account doesn't belong to any company.</p>" : companies}
<p class="muted">Payments run in Stripe's test mode: no real money is taken. Card details are typed on Stripe's page and never reach Stockroom.</p>
<form method="post" action="${PLANS_SIGN_OUT_PATH}">
<p class="muted">Signed in as ${escapeHtml(view.email)}. <button type="submit">Sign out</button></p>
</form>`,
  );
}

/** One company. A member sees the plan and the usage; only an admin gets buttons. */
function section(company: CompanySection, plans: Plan[]): string {
  const { current, usage } = company;
  const status = statusText(current);
  return `<h2>${escapeHtml(company.name)}</h2>
<p><strong>${escapeHtml(current.plan.name)} plan</strong> (${escapeHtml(priceText(current.plan))}, ${creditsText(current.plan.monthlyCredits)} a month)</p>
${status === null ? "" : `<p>${escapeHtml(status)}</p>`}
<p>${escapeHtml(usageText({ ...usage, limit: current.plan.monthlyCredits }))} ${escapeHtml(startsAgain(usage.period))}</p>
${company.role === "admin" ? buttons(company, plans) : `<p class="muted">Only an admin of the company can change its plan.</p>`}`;
}

/**
 * An admin's buttons: the bigger plans, and for a company Stripe knows, its own page for changing the
 * card, changing the plan or cancelling. The server checks everything again when one is pressed.
 */
function buttons({ orgId, current }: CompanySection, plans: Plan[]): string {
  const bigger = plans
    .filter((plan) => plan.rank > current.plan.rank)
    .map(
      (plan) =>
        `<button type="submit" name="plan" value="${escapeHtml(plan.id)}">Upgrade to ${escapeHtml(plan.name)}: ${escapeHtml(priceText(plan))}, ${creditsText(plan.monthlyCredits)}</button>`,
    );
  const upgrade =
    bigger.length === 0
      ? ""
      : `<form method="post" action="${PLANS_CHECKOUT_PATH}">
${hidden("organizationId", orgId)}
${bigger.join("\n")}
</form>`;
  const manage =
    current.customerId === null
      ? ""
      : `<form method="post" action="${PLANS_MANAGE_PATH}">
${hidden("organizationId", orgId)}
<button type="submit">Change the card, change the plan or cancel</button>
</form>`;
  return `${upgrade}\n${manage}`;
}
