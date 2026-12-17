// Step 20: what the plans page does (specs/step-20-billing-and-distribution/plan.md, decisions 5 and 8).
//
//   GET  /plans            the page; with ?plan=&expires=&sig=, a link from the chat: straight to Stripe
//   POST /plans/checkout   an admin chose a plan: to Stripe's payment page
//   POST /plans/manage     an admin opens Stripe's customer portal
//   POST /plans/sign-in    the page's own sign-in form
//   POST /plans/sign-out
//
// Who is asking comes only from the session cookie, and which companies they may see only from their
// memberships in D1, read on every request. A company ID in a form is looked up among those and is never
// trusted by itself. Every POST must come from this page (the Origin check the sign-in pages use).
//
// Nothing here says a plan has changed. Coming back from Stripe proves nothing, since anyone can type the
// address: the page shows what Neon holds, and only the webhook writes that.

import { TOO_MANY_ATTEMPTS, WRONG_CREDENTIALS, forward, fromOwnPage, readForm } from "../auth/page-routes";
import { pageResponse, redirectResponse, renderMessage } from "../auth/pages";
import type { Auth } from "../auth/auth";
import { type Membership, listMemberships } from "../auth/companies";
import { withSharedDatabase } from "../tenancy/router";
import { type CheckoutEnv, type PaymentStart, openPortal, startPayment } from "./checkout";
import { PLANS_PATH, plansAddress } from "./links";
import {
  type CompanySection,
  PLANS_CHECKOUT_PATH,
  PLANS_MANAGE_PATH,
  PLANS_SIGN_IN_PATH,
  PLANS_SIGN_OUT_PATH,
  renderPlans,
  renderPlansSignIn,
} from "./plans-page";
import { PAID_PLAN_IDS, type PaidPlanId, listPlans, readCompanyPlan } from "./store";
import { StripeSetupError, paymentErrorKind } from "./stripe";
import { type LinkSecretEnv, fitsClaim } from "./upgrade-link";
import type { CompanyUsage } from "./usage";
import { companyUsage } from "./usage-client";

/** What the plans page needs from the Worker. */
export interface PlansEnv extends CheckoutEnv, LinkSecretEnv {
  BETTER_AUTH_URL: string;
  COMPANY_USAGE: DurableObjectNamespace<CompanyUsage>;
}

export const WRONG_PAGE = "This form must be sent from the Stockroom plans page.";
export const LINK_EXPIRED = "That link has expired. Choose a plan here, or ask for a new link in the chat.";
export const LINK_NOT_YOURS =
  "That link was made for another account or another company. Sign out and sign in with the account you use in the chat, or choose a plan here.";
export const THANK_YOU =
  "Thank you. The new plan shows here once Stripe has confirmed the payment, usually within a few seconds. If you still see the old plan, open this page again.";

/** Why a payment didn't start, in words for the person, with the page's HTTP status. */
const REFUSALS: Record<Extract<PaymentStart, { kind: "refused" }>["why"], { status: number; text: string }> = {
  not_admin: { status: 403, text: "Only an admin of the company can change its plan. Nothing was started." },
  too_many: { status: 429, text: "Too many changes in a minute. Wait a minute and try again." },
  not_set_up: { status: 503, text: "Payments aren't set up on this server yet, so nothing was started." },
  already_on_plan: { status: 409, text: "The company is already on that plan." },
  payment_on_its_way: {
    status: 409,
    text: "A payment for this company was just made, and Stripe's confirmation is on its way. Open this page again in a minute.",
  },
  payment_unconfirmed: {
    status: 409,
    text:
      "This company has paid, but Stripe's confirmation never reached us, so no second payment was started. The people who run this " +
      "server can see that in their log. The plan changes as soon as they have the confirmation sent again.",
  },
  never_paid: { status: 409, text: "This company has no subscription yet, so there is nothing to change. Choose a plan here." },
  not_known_to_stripe: {
    status: 409,
    text: "Stripe has no record of this company's subscription any more, so there is nothing to change. Choose a plan here to start a new one.",
  },
};

const NOT_STARTED = "The payment page couldn't be opened just now. Nothing was charged and nothing was changed. Try again in a minute.";

/** The person, from their session. */
interface Person {
  userId: string;
  email: string;
}

/** Serves one request for the plans page, or returns null when it has no such method and path. */
export async function servePlans(request: Request, env: PlansEnv, getAuth: () => Auth): Promise<Response | null> {
  const url = new URL(request.url);
  switch (`${request.method} ${url.pathname}`) {
    case `GET ${PLANS_PATH}`:
      return showPlans(request, url, env, getAuth);
    case `POST ${PLANS_CHECKOUT_PATH}`:
      return choosePlan(request, env, getAuth);
    case `POST ${PLANS_MANAGE_PATH}`:
      return managePlan(request, env, getAuth);
    case `POST ${PLANS_SIGN_IN_PATH}`:
      return signIn(request, env, getAuth);
    case `POST ${PLANS_SIGN_OUT_PATH}`:
      return signOut(request, env, getAuth);
    default:
      return null;
  }
}

async function showPlans(request: Request, url: URL, env: PlansEnv, getAuth: () => Auth): Promise<Response> {
  const link = linkIn(url.searchParams);
  const person = await personIn(request, getAuth());
  if (person === null) return pageResponse(renderPlansSignIn({ link: link?.query ?? "" }));
  if (link !== null) return followLink(env, person, link);
  return plansPage(env, person, url.searchParams.has("paid") ? { notice: THANK_YOU } : {});
}

/**
 * A link from the chat. Its signature is worked out again for this person in each of their companies. It
 * fits one of them only if upgrade_plan made it for exactly them, there and for that plan. Then the
 * payment starts, with every check an admin's click on the page has.
 */
async function followLink(env: PlansEnv, person: Person, link: ChatLink): Promise<Response> {
  if (link.expires * 1000 <= Date.now()) return plansPage(env, person, { error: LINK_EXPIRED }, 410);
  for (const company of await listMemberships(env.DB, person.userId)) {
    const claim = { orgId: company.orgId, userId: person.userId, planId: link.planId, expires: link.expires };
    if (await fitsClaim(env, claim, link.signature)) return pay(env, person, company, link.planId);
  }
  return plansPage(env, person, { error: LINK_NOT_YOURS }, 403);
}

async function choosePlan(request: Request, env: PlansEnv, getAuth: () => Auth): Promise<Response> {
  const asked = await companyInForm(request, env, getAuth);
  if (asked instanceof Response) return asked;
  const planId = paidPlan(asked.form.get("plan"));
  return planId === null ? redirectResponse(PLANS_PATH) : pay(env, asked.person, asked.company, planId);
}

async function managePlan(request: Request, env: PlansEnv, getAuth: () => Auth): Promise<Response> {
  const asked = await companyInForm(request, env, getAuth);
  if (asked instanceof Response) return asked;
  const { person, company } = asked;
  return sendOn(env, person, company, (buyer) => openPortal(env, buyer, plansAddress(env)));
}

function pay(env: PlansEnv, person: Person, company: Membership, planId: PaidPlanId): Promise<Response> {
  return sendOn(env, person, company, (buyer) => startPayment(env, buyer, planId, plansAddress(env)));
}

/** Starts something at Stripe and sends the person there, or shows the page again and says why not. */
async function sendOn(
  env: PlansEnv,
  person: Person,
  company: Membership,
  start: (buyer: { userId: string; orgId: string; companyName: string; requestId: string }) => Promise<PaymentStart>,
): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const started = await start({ userId: person.userId, orgId: company.orgId, companyName: company.name, requestId });
    if (started.kind === "go") return redirectResponse(started.url);
    const { status, text } = REFUSALS[started.why];
    return await plansPage(env, person, { error: text }, status);
  } catch (error) {
    console.error(JSON.stringify({ org: company.orgId, request: requestId, event: "checkout.failed", error: paymentErrorKind(error) }));
    return error instanceof StripeSetupError
      ? plansPage(env, person, { error: REFUSALS.not_set_up.text }, REFUSALS.not_set_up.status)
      : pageResponse(renderMessage("Try again", NOT_STARTED), 502);
  }
}

/** Signs in through Better Auth, as the sign-in page does, then back to the page (or to the link). */
async function signIn(request: Request, env: PlansEnv, getAuth: () => Auth): Promise<Response> {
  if (!fromOwnPage(request, env)) return refuse();
  const form = await readForm(request);
  const link = linkIn(new URLSearchParams(form.get("link") ?? ""))?.query ?? "";
  const body = { email: form.get("email") ?? "", password: form.get("password") ?? "" };
  const answer = await forward(request, env, getAuth(), "/api/auth/sign-in/email", body);
  if (answer.status === 429) return pageResponse(renderPlansSignIn({ link, error: TOO_MANY_ATTEMPTS }), 429);
  // One message for a wrong password and an unknown address, so the page never says which accounts exist.
  if (!answer.ok) return pageResponse(renderPlansSignIn({ link, error: WRONG_CREDENTIALS }), 400);
  return backToPlans(answer, link);
}

async function signOut(request: Request, env: PlansEnv, getAuth: () => Auth): Promise<Response> {
  if (!fromOwnPage(request, env)) return refuse();
  return backToPlans(await forward(request, env, getAuth(), "/api/auth/sign-out", {}), "");
}

/** A 302 to the page, with the cookies Better Auth set: a new session, or a cleared one. */
function backToPlans(answer: Response, link: string): Response {
  const response = redirectResponse(link === "" ? PLANS_PATH : `${PLANS_PATH}?${link}`);
  for (const cookie of answer.headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
  return response;
}

/** The page for a signed-in person, from D1, Neon and the counters as they are now. */
async function plansPage(env: PlansEnv, person: Person, said: { notice?: string; error?: string }, status = 200): Promise<Response> {
  const requestId = crypto.randomUUID();
  const memberships = await listMemberships(env.DB, person.userId);
  try {
    // One company after another: each read is a connection of its own, and a Worker has only a few.
    const companies: CompanySection[] = [];
    let plans: CompanySection["current"]["plan"][] = [];
    for (const { orgId, name, role } of memberships) {
      const read = await withSharedDatabase({ orgId, requestId }, env, async (db) => ({ current: await readCompanyPlan(db), plans: await listPlans(db) }));
      plans = read.plans;
      const usage = await companyUsage({ orgId, userId: person.userId }, env.COMPANY_USAGE).read();
      companies.push({ orgId, name, role, current: read.current, usage });
    }
    return pageResponse(renderPlans({ email: person.email, plans, companies, ...said }), status);
  } catch (error) {
    console.error(JSON.stringify({ org: null, request: requestId, event: "plans_page.failed", error: error instanceof Error ? error.name : typeof error }));
    return pageResponse(renderMessage("Try again", "Your company's plan couldn't be read just now. Nothing was changed. Try again in a minute."), 503);
  }
}

/** The signed-in person and the company a form names, if it is one of theirs; or the answer to send instead. */
async function companyInForm(
  request: Request,
  env: PlansEnv,
  getAuth: () => Auth,
): Promise<Response | { form: Map<string, string>; person: Person; company: Membership }> {
  if (!fromOwnPage(request, env)) return refuse();
  const form = await readForm(request);
  const person = await personIn(request, getAuth());
  if (person === null) return pageResponse(renderPlansSignIn({ link: "", error: "Your sign-in has ended. Sign in again." }), 401);
  const company = (await listMemberships(env.DB, person.userId)).find((one) => one.orgId === form.get("organizationId"));
  // Not one of theirs, or not any more: the page, which lists the ones that are.
  return company === undefined ? redirectResponse(PLANS_PATH) : { form, person, company };
}

async function personIn(request: Request, auth: Auth): Promise<Person | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session === null ? null : { userId: session.user.id, email: session.user.email };
}

/** The signed part of a link from the chat, checked for shape only. `query` is the same, ready for an address. */
interface ChatLink {
  planId: PaidPlanId;
  expires: number;
  signature: string;
  query: string;
}

function linkIn(params: URLSearchParams): ChatLink | null {
  const planId = paidPlan(params.get("plan"));
  const expires = params.get("expires") ?? "";
  const signature = params.get("sig") ?? "";
  if (planId === null || !/^\d{1,12}$/.test(expires) || !/^[0-9a-f]{64}$/.test(signature)) return null;
  return { planId, expires: Number(expires), signature, query: new URLSearchParams({ plan: planId, expires, sig: signature }).toString() };
}

function paidPlan(value: string | null | undefined): PaidPlanId | null {
  return PAID_PLAN_IDS.find((id) => id === value) ?? null;
}

function refuse(): Response {
  return pageResponse(renderMessage("Refused", WRONG_PAGE), 403);
}
