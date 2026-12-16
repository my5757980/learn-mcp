// Step 20: the part of `npm run stripe:setup:production` that talks to Stripe (scripts/stripe-objects.ts),
// in Node. The real Stripe library runs against a made-up account: the fake below keeps what it was
// asked to make, so a second run meets what the first one left, as it would at Stripe.
import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { type PaidPlan, removeEndpoints, setUpStripe } from "../../scripts/stripe-objects.ts";
import { PLAN_EVENTS, PORTAL_MARK, isTestKey } from "../../src/billing/stripe.ts";

const ORIGIN = "https://stockroom.example.test";
const PLANS: PaidPlan[] = [
  { name: "Pro", priceCents: 2900, lookupKey: "stockroom_pro_monthly" },
  { name: "Team", priceCents: 9900, lookupKey: "stockroom_team_monthly" },
];
/** A made-up key. Joined here, so nothing in this file looks like a real one. */
const TEST_KEY = ["sk", "test", "madeup"].join("_");

type Fields = Record<string, string>;

/** A made-up Stripe account. */
class Account {
  prices: { id: string; product: string; lookup_key: string; unit_amount: number; currency: string; recurring: { interval: string } }[] = [];
  portals: { id: string; metadata: Record<string, string>; fields?: Fields }[] = [{ id: "bpc_default", metadata: {} }];
  endpoints: { id: string; url: string; fields?: Fields }[] = [{ id: "we_elsewhere", url: "https://another.example.test/hook" }];
  /** Everything that changed something, such as "POST /v1/prices". */
  changes: string[] = [];
  private made = 0;

  readonly stripe = new Stripe(TEST_KEY, {
    maxNetworkRetries: 0,
    telemetry: false,
    httpClient: Stripe.createFetchHttpClient((async (input: RequestInfo | URL, init?: RequestInit) => this.answer(new Request(input, init))) as typeof fetch),
  });

  private async answer(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const what = `${request.method} ${pathname}`;
    const fields: Fields = Object.fromEntries(request.method === "GET" ? searchParams : new URLSearchParams(await request.text()));
    if (request.method !== "GET") this.changes.push(what);
    const list = (data: unknown[]) => Response.json({ object: "list", data, has_more: false });
    const id = (prefix: string) => `${prefix}_made${(this.made += 1)}`;
    switch (what) {
      case "GET /v1/prices":
        return list(this.prices.filter((price) => price.lookup_key === fields["lookup_keys[0]"]));
      case "POST /v1/prices": {
        const price = {
          id: id("price"),
          product: id("prod"),
          lookup_key: fields.lookup_key,
          unit_amount: Number(fields.unit_amount),
          currency: fields.currency,
          recurring: { interval: fields["recurring[interval]"] },
        };
        this.prices.push(price);
        return Response.json(price);
      }
      case "GET /v1/billing_portal/configurations":
        return list(this.portals);
      case "POST /v1/billing_portal/configurations": {
        const settings = { id: id("bpc"), metadata: { [PORTAL_MARK.key]: fields[`metadata[${PORTAL_MARK.key}]`] }, fields };
        this.portals.push(settings);
        return Response.json(settings);
      }
      case "GET /v1/webhook_endpoints":
        return list(this.endpoints.map(({ id: endpointId, url }) => ({ id: endpointId, url })));
      case "POST /v1/webhook_endpoints": {
        const endpoint = { id: id("we"), url: fields.url, fields };
        this.endpoints.push(endpoint);
        return Response.json({ ...endpoint, secret: `secret-of-${endpoint.id}` });
      }
    }
    const [, kind, target] = /^(?:POST|DELETE) \/v1\/(billing_portal\/configurations|webhook_endpoints)\/(\w+)$/.exec(what) ?? [];
    if (kind === "webhook_endpoints" && request.method === "DELETE") {
      this.endpoints = this.endpoints.filter((endpoint) => endpoint.id !== target);
      return Response.json({ id: target, deleted: true });
    }
    const portal = this.portals.find((settings) => settings.id === target);
    if (portal === undefined) return Response.json({ error: { type: "invalid_request_error", message: `No ${what}.` } }, { status: 404 });
    portal.fields = fields;
    return Response.json(portal);
  }
}

let account: Account;
beforeEach(() => {
  account = new Account();
});

describe("setting up a Stripe test account", () => {
  it("makes a monthly price in US dollars for each paid plan, with the key the server finds it by", async () => {
    const { done } = await setUpStripe(account.stripe, PLANS, ORIGIN);
    expect(account.prices.map(({ lookup_key, unit_amount, currency, recurring }) => ({ lookup_key, unit_amount, currency, ...recurring }))).toEqual([
      { lookup_key: "stockroom_pro_monthly", unit_amount: 2900, currency: "usd", interval: "month" },
      { lookup_key: "stockroom_team_monthly", unit_amount: 9900, currency: "usd", interval: "month" },
    ]);
    expect(done).toEqual([
      "Pro: $29 a month, made now.",
      "Team: $99 a month, made now.",
      "Customer portal: settings made now.",
      `Webhook: ${ORIGIN}/stripe/webhook, for 4 kinds of event.`,
    ]);
  });

  it("lets an admin switch between the two plans, see the bills and cancel at the end of the paid month", async () => {
    await setUpStripe(account.stripe, PLANS, ORIGIN);
    const ours = account.portals.find((settings) => settings.metadata[PORTAL_MARK.key] === PORTAL_MARK.value);
    const update = "features[subscription_update]";
    expect(ours?.fields).toMatchObject({
      default_return_url: `${ORIGIN}/plans`,
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[subscription_cancel][mode]": "at_period_end",
      [`${update}[default_allowed_updates][0]`]: "price",
      [`${update}[products][0][product]`]: account.prices[0].product,
      [`${update}[products][0][prices][0]`]: account.prices[0].id,
      [`${update}[products][1][prices][0]`]: account.prices[1].id,
      [`${update}[proration_behavior]`]: "always_invoice",
      [`${update}[schedule_at_period_end][conditions][0][type]`]: "decreasing_item_amount",
    });
  });

  it("asks for the events the server uses and no others, in the version of the API its library knows", async () => {
    const { signingSecret, oldEndpoints } = await setUpStripe(account.stripe, PLANS, ORIGIN);
    const endpoint = account.endpoints.at(-1);
    expect(endpoint?.url).toBe(`${ORIGIN}/stripe/webhook`);
    const events = Object.entries(endpoint?.fields ?? {}).filter(([name]) => name.startsWith("enabled_events"));
    expect(events.map(([, value]) => value)).toEqual([...PLAN_EVENTS]);
    expect(endpoint?.fields?.api_version).toBe(Stripe.API_VERSION);
    expect(signingSecret).toBe(`secret-of-${endpoint?.id}`);
    expect(oldEndpoints).toEqual([]);
  });

  it("never puts the signing secret among the lines it prints", async () => {
    const { signingSecret, done } = await setUpStripe(account.stripe, PLANS, ORIGIN);
    expect(done.join("\n")).not.toContain(signingSecret);
  });

  it("finds its prices and settings on a second run, and makes only a new endpoint, whose older one can then go", async () => {
    await setUpStripe(account.stripe, PLANS, ORIGIN);
    const [first] = account.endpoints.slice(-1);
    account.changes = [];
    const again = await setUpStripe(account.stripe, PLANS, ORIGIN);
    expect(account.prices).toHaveLength(2);
    expect(account.portals).toHaveLength(2);
    expect(account.changes).toEqual([`POST /v1/billing_portal/configurations/${account.portals[1].id}`, "POST /v1/webhook_endpoints"]);
    expect(again.done[0]).toBe("Pro: $29 a month, already there.");

    // The old one stays until the Worker has the new secret, and nobody else's is ever touched.
    expect(again.oldEndpoints).toEqual([first.id]);
    await removeEndpoints(account.stripe, again.oldEndpoints);
    expect(account.endpoints.map((endpoint) => endpoint.id)).toEqual(["we_elsewhere", expect.stringMatching(/^we_made/)]);
    expect(account.endpoints[1].id).not.toBe(first.id);
  });

  it("stops before it changes anything when a price with our key asks for another amount", async () => {
    account.prices.push({ id: "price_old", product: "prod_old", lookup_key: "stockroom_team_monthly", unit_amount: 7900, currency: "usd", recurring: { interval: "month" } });
    await expect(setUpStripe(account.stripe, PLANS, ORIGIN)).rejects.toThrow("stockroom_team_monthly that isn't $99 a month, so nothing was changed");
    expect(account.changes).toEqual([]);
  });
});

describe("the key the setup takes", () => {
  it("is a test key of any kind, and never a live one, a publishable one or a webhook secret", () => {
    expect(isTestKey(TEST_KEY)).toBe(true);
    // A restricted key, and the key of a sandbox made without an account (`stripe sandbox create`).
    for (const kind of ["rk", "rkcs"]) expect(isTestKey([kind, "test", "madeup"].join("_")), kind).toBe(true);
    for (const other of [["sk", "live", "madeup"], ["rk", "live", "madeup"], ["rkcs", "live", "madeup"], ["pk", "test", "madeup"], ["whsec", "madeup"], ["change-me"], [""]]) {
      expect(isTestKey(other.join("_")), other.join("_")).toBe(false);
    }
  });
});
