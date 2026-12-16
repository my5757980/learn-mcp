// Step 20: what this server needs in its owner's Stripe account (BILLING.md, "Setting up Stripe"). The
// part of `npm run stripe:setup:production` that talks only to Stripe; scripts/stripe-setup.ts does the
// rest, and test/build/stripe-setup.test.ts runs this against a made-up Stripe.
//
// Three things, each found again on a later run instead of made twice:
// - a monthly price for each paid plan, with the amount the database's own price list has and the lookup
//   key the server finds it by;
// - the customer portal's settings: what an admin may do there;
// - the webhook endpoint, told to send only the events the server uses, in the version of Stripe's API
//   that this step's library was made for.
import Stripe from "stripe";
import { PLANS_PATH } from "../src/billing/links.ts";
import { PLAN_EVENTS, PORTAL_MARK, WEBHOOK_PATH } from "../src/billing/stripe.ts";

/** A paid plan, as the price list (public.plans) has it. */
export interface PaidPlan {
  name: string;
  priceCents: number;
  lookupKey: string;
}

/** What setUpStripe did. */
export interface StripeReady {
  /** The new endpoint's signing secret. Stripe shows it only this once, and it must never be printed. */
  signingSecret: string;
  /** The endpoints that earlier runs made for the same address, to remove once the Worker has the new secret. */
  oldEndpoints: string[];
  /** What was done, a line each, with nothing secret in it. */
  done: string[];
}

/** Makes what is missing in the account, and a new webhook endpoint. `origin` is the server's address. */
export async function setUpStripe(stripe: Stripe, plans: readonly PaidPlan[], origin: string): Promise<StripeReady> {
  const done: string[] = [];
  const products: { product: string; prices: string[] }[] = [];
  // All looked up before any is made, so a price that can't be used stops the run before it changes anything.
  const found: (Stripe.Price | undefined)[] = [];
  for (const plan of plans) found.push(await findPrice(stripe, plan));
  for (const [index, plan] of plans.entries()) {
    const price = found[index] ?? (await makePrice(stripe, plan));
    products.push({ product: idOf(price.product), prices: [price.id] });
    done.push(`${plan.name}: ${dollars(plan)} a month, ${found[index] === undefined ? "made now" : "already there"}.`);
  }
  done.push(`Customer portal: ${await portal(stripe, products, origin)}.`);

  // Stripe gives an endpoint's secret only when it is made, so a run always makes a new one. The old ones
  // stay until the Worker has the new secret: until then their events still count.
  const url = new URL(WEBHOOK_PATH, origin).toString();
  const { data: endpoints } = await stripe.webhookEndpoints.list({ limit: 100 });
  const endpoint = await stripe.webhookEndpoints.create({
    url,
    enabled_events: [...PLAN_EVENTS],
    api_version: Stripe.API_VERSION,
    description: "Stockroom (learn-mcp step 20): changes a company's plan",
  });
  if (endpoint.secret === undefined) throw new Error("Stripe made the webhook endpoint without giving its signing secret.");
  done.push(`Webhook: ${url}, for ${PLAN_EVENTS.length} kinds of event.`);
  return { signingSecret: endpoint.secret, oldEndpoints: endpoints.filter((one) => one.url === url).map((one) => one.id), done };
}

/** Removes the endpoints that a newer one replaced. */
export async function removeEndpoints(stripe: Stripe, ids: readonly string[]): Promise<void> {
  for (const id of ids) await stripe.webhookEndpoints.del(id);
}

/** The plan's price from an earlier run, found by its lookup key. */
async function findPrice(stripe: Stripe, plan: PaidPlan): Promise<Stripe.Price | undefined> {
  const { data } = await stripe.prices.list({ lookup_keys: [plan.lookupKey], active: true, limit: 1 });
  const price = data[0];
  // Stripe never changes a price's amount. Moving the key to a new price would leave the companies that
  // pay the old one with a price this server doesn't know, so it stops instead.
  if (price !== undefined && (price.unit_amount !== plan.priceCents || price.currency !== "usd" || price.recurring?.interval !== "month")) {
    throw new Error(
      `Stripe has a price with the key ${plan.lookupKey} that isn't ${dollars(plan)} a month, so nothing was changed. ` +
        "To sell at another price, give the plan a new lookup key in a migration (BILLING.md).",
    );
  }
  return price;
}

function makePrice(stripe: Stripe, plan: PaidPlan): Promise<Stripe.Price> {
  return stripe.prices.create({
    currency: "usd",
    unit_amount: plan.priceCents,
    recurring: { interval: "month" },
    lookup_key: plan.lookupKey,
    product_data: { name: `Stockroom ${plan.name}` },
  });
}

/** Makes this server's portal settings, or brings the ones it made before up to date. */
async function portal(stripe: Stripe, products: { product: string; prices: string[] }[], origin: string): Promise<string> {
  const settings = {
    business_profile: { headline: "Your company's Stockroom plan" },
    default_return_url: new URL(PLANS_PATH, origin).toString(),
    // How the server finds these settings among the account's others.
    metadata: { [PORTAL_MARK.key]: PORTAL_MARK.value },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // A cancelled plan stays until the end of the month that is paid for.
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["price"],
        products,
        // A bigger plan is paid for at once. A smaller one starts when the paid month ends.
        proration_behavior: "always_invoice",
        schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }] },
      },
    },
  } satisfies Stripe.BillingPortal.ConfigurationCreateParams;
  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const ours = data.find((one) => one.metadata?.[PORTAL_MARK.key] === PORTAL_MARK.value);
  if (ours === undefined) {
    await stripe.billingPortal.configurations.create(settings);
    return "settings made now";
  }
  await stripe.billingPortal.configurations.update(ours.id, settings);
  return "settings up to date";
}

const dollars = ({ priceCents }: PaidPlan) => `$${priceCents / 100}`;
const idOf = (linked: string | { id: string }) => (typeof linked === "string" ? linked : linked.id);
