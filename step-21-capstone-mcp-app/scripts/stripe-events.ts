// Step 20: the end of `npm run stripe:setup:production` (scripts/stripe-setup.ts): makes sure that the
// deployed server believes the new webhook endpoint, then sends it the events it never got.
//
// Stripe sends an event again for a while when the server refuses it, as it does while the Worker holds
// another endpoint's secret or the database is down. After that it gives up. It sends nothing more to an
// endpoint that was removed, and a new endpoint hears only of what happens next. A payment in between would
// be lost for good: the company pays, and stays on Free.
//
// Stripe keeps every event for 30 days and knows which ones it couldn't deliver. So this posts those to the
// webhook, signed with the new endpoint's secret, as Stripe would have. The webhook stays the only thing
// that changes a plan, and it handles each event once, so an event that did arrive changes nothing.
import Stripe from "stripe";
import { PLAN_EVENTS, WEBHOOK_PATH } from "../src/billing/stripe.ts";

/** The server whose webhook is posted to. A test passes its own `fetch` and doesn't really wait. */
export interface Server {
  /** Such as https://learn-mcp-step-21.example.workers.dev. */
  origin: string;
  signingSecret: string;
  fetch?: typeof fetch;
  wait?: (milliseconds: number) => Promise<void>;
}

const sleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Posts one event, signed as Stripe signs it, and gives the answer's status. */
async function post({ origin, signingSecret, fetch: send = fetch }: Server, event: object): Promise<number> {
  const payload = JSON.stringify(event);
  // The library's name for making Stripe's own header: the time, and an HMAC of the time and the body.
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });
  const response = await send(new URL(WEBHOOK_PATH, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": signature },
    body: payload,
  });
  await response.body?.cancel();
  return response.status;
}

/** How often, and how many times, the server is asked whether it believes the new secret: for a minute. */
const ASK_EVERY_MS = 3_000;
const ASK_TIMES = 20;

/**
 * Waits until the server believes the new secret, which takes a few seconds to reach it. False when it still
 * doesn't after a minute. The event it posts is of a kind the server doesn't know, so it changes nothing.
 */
export async function believesSecret(server: Server): Promise<boolean> {
  const { wait = sleep } = server;
  for (let time = 1; time <= ASK_TIMES; time++) {
    const check = {
      id: "evt_stockroom_setup_check",
      object: "event",
      type: "stockroom.setup_check",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      data: { object: {} },
    };
    if ((await post(server, check)) === 200) return true;
    if (time < ASK_TIMES) await wait(ASK_EVERY_MS);
  }
  return false;
}

/**
 * Posts every event of the last 30 days that Stripe couldn't deliver, and counts the ones the server took and
 * the ones it didn't. Oldest first, because what happens to a subscription counts only once its payment has.
 */
export async function sendMissedEvents(stripe: Stripe, server: Server): Promise<{ taken: number; refused: number }> {
  const missed: Stripe.Event[] = [];
  for await (const event of stripe.events.list({ types: [...PLAN_EVENTS], delivery_success: false, limit: 100 })) missed.push(event);
  let taken = 0;
  for (const event of missed.reverse()) if ((await post(server, event)) === 200) taken += 1;
  return { taken, refused: missed.length - taken };
}
