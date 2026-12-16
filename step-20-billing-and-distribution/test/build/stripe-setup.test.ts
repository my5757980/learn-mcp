// Step 20: what `npm run stripe:setup:production` does with Stripe (scripts/stripe-objects.ts) and then with
// the deployed server (scripts/stripe-events.ts), in Node. The real Stripe library runs against a made-up
// account: the fake below keeps what it was asked to make, so a second run meets what the first one left,
// as it would at Stripe.
import { existsSync, writeFileSync } from "node:fs";
import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { type Server, believesSecret, sendMissedEvents } from "../../scripts/stripe-events.ts";
import { type PaidPlan, removeEndpoints, setUpStripe } from "../../scripts/stripe-objects.ts";
import { makeSandbox } from "../../scripts/stripe-sandbox.ts";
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
  /** Stripe's events, the newest first as Stripe lists them, and whether each was delivered. */
  events: { id: string; type: string; delivered: boolean }[] = [];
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
      case "GET /v1/events": {
        // Two to a page, so reading them all takes more than one request.
        const asked = Object.entries(fields).filter(([name]) => name.startsWith("types")).map(([, type]) => type);
        const missed = this.events.filter((event) => asked.includes(event.type) && String(event.delivered) === fields.delivery_success);
        const from = missed.findIndex((event) => event.id === fields.starting_after) + 1;
        const data = missed.slice(from, from + 2).map(({ id: eventId, type }) => ({ id: eventId, object: "event", type, livemode: false }));
        return Response.json({ object: "list", data, has_more: from + 2 < missed.length });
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
      `Webhook: ${ORIGIN}/stripe/webhook, for 3 kinds of event.`,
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

describe("the events Stripe couldn't deliver", () => {
  const SECRET = ["whsec", "bmV3"].join("_");

  /** The deployed server, which believes the new secret only after it was asked `slow` times. */
  function deployed(slow = 0): Server & { got: string[]; waited: number[]; answers: Record<string, number> } {
    const got: string[] = [];
    const waited: number[] = [];
    const answers: Record<string, number> = {};
    let asked = 0;
    return {
      origin: ORIGIN,
      signingSecret: SECRET,
      got,
      waited,
      answers,
      wait: async (milliseconds) => void waited.push(milliseconds),
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        expect(`${request.method} ${request.url}`).toBe(`POST ${ORIGIN}/stripe/webhook`);
        asked += 1;
        if (asked <= slow) return new Response("Not a signed event.", { status: 400 });
        // The same check the Worker makes: Stripe's library, over the raw body.
        const event = Stripe.webhooks.constructEvent(await request.text(), request.headers.get("Stripe-Signature") ?? "", SECRET);
        got.push(event.id);
        return new Response("Handled.", { status: answers[event.id] ?? 200 });
      }) as typeof fetch,
    };
  }

  it("are sent once the server believes the new secret, which can take it a few seconds", async () => {
    const server = deployed(3);
    expect(await believesSecret(server)).toBe(true);
    expect(server.waited).toEqual([3_000, 3_000, 3_000]);
    // What it was asked with is no kind of event the server acts on.
    expect(server.got).toEqual(["evt_stockroom_setup_check"]);
  });

  it("stay where they are when the server doesn't believe the secret after a minute", async () => {
    const server = deployed(1_000);
    expect(await believesSecret(server)).toBe(false);
    expect(server.waited.reduce((total, one) => total + one, 0)).toBeLessThanOrEqual(60_000);
    expect(server.got).toEqual([]);
  });

  it("are all sent to the webhook, the oldest first, and no others", async () => {
    account.events = [
      { id: "evt_cancelled", type: "customer.subscription.deleted", delivered: false },
      { id: "evt_changed", type: "customer.subscription.updated", delivered: false },
      { id: "evt_arrived", type: "customer.subscription.updated", delivered: true },
      { id: "evt_invoice", type: "invoice.paid", delivered: false },
      { id: "evt_paid", type: "checkout.session.completed", delivered: false },
    ];
    const server = deployed();
    expect(await sendMissedEvents(account.stripe, server)).toEqual({ taken: 3, refused: 0 });
    expect(server.got).toEqual(["evt_paid", "evt_changed", "evt_cancelled"]);
    expect(account.changes).toEqual([]);
  });

  it("are counted when the server doesn't take them, so the run can say that it must be run again", async () => {
    account.events = [
      { id: "evt_second", type: "customer.subscription.updated", delivered: false },
      { id: "evt_first", type: "checkout.session.completed", delivered: false },
    ];
    const server = deployed();
    server.answers.evt_second = 503;
    expect(await sendMissedEvents(account.stripe, server)).toEqual({ taken: 1, refused: 1 });
    expect(await sendMissedEvents(new Account().stripe, server)).toEqual({ taken: 0, refused: 0 });
  });
});

describe("a test account for somebody who has none", () => {
  const KEY = ["rkcs", "test", "madeup"].join("_");
  const made = { secret_key: KEY, publishable_key: "pk", claim_url: "https://dashboard.example.test/claim", account_id: "acct_madeup", expires_at: "2026-12-23" };
  /** What Stripe's tool prints around its answer. */
  const printed = (answer: object) => `Setting up your sandbox... done.\n${JSON.stringify(answer, null, 2)}\n\nUse the keys above to start building your integration.\n`;

  it("is made by Stripe's tool from an email address, with a settings file that doesn't stay", async () => {
    const runs: string[][] = [];
    const sandbox = await makeSandbox("learner+stripe@example.com", async (args) => {
      runs.push(args);
      writeFileSync(args.at(-1) ?? "", KEY);
      return printed(made);
    });
    expect(sandbox).toEqual({ secretKey: KEY, endsOn: "2026-12-23" });
    expect(runs).toEqual([["sandbox", "create", "--non-interactive", "--email", "learner+stripe@example.com", "--config", expect.stringMatching(/config\.toml$/)]]);
    expect(existsSync(runs[0].at(-1) ?? "")).toBe(false);
  });

  it("isn't asked for with anything that isn't an email address", async () => {
    for (const email of ["", "learner", "a@b", "a@example.com & calc", "%PATH%@example.com", "a@example.com\"", "--from-git@example.com", "a b@example.com"]) {
      await expect(makeSandbox(email, async () => printed(made)), email).rejects.toThrow("isn't an email address");
    }
  });

  it("isn't there when the tool gives no test key, and the error says why without a key, a link or an address", async () => {
    const said = async (output: string) => {
      const refused = await makeSandbox("learner@example.com", async () => output).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(Error);
      return (refused as Error).message;
    };
    const start = "Stripe's tool made no test account. Try again in a few minutes. It said: ";
    expect(await said("")).toBe(start);
    expect(await said("Too many sandboxes\n for learner@example.com.\n Sign in at https://dashboard.example.test/x?token=1 instead.")).toBe(
      `${start}Too many sandboxes for *** Sign in at *** instead.`,
    );
    const live = ["sk", "live", "madeup"].join("_");
    expect(await said(printed({ ...made, secret_key: live }))).not.toMatch(/madeup|claim\b.*http/);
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
