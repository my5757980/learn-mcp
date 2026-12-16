// npm run stripe:setup:production (step 20; BILLING.md, "Setting up Stripe"): makes what this server needs
// in a Stripe TEST account, then gives the deployed Worker its two Stripe secrets.
//
// The learner runs this in their own terminal, because it asks for a Stripe key
// (docs/cloudflare-cli-with-your-agent.md): no key passes through a chat. The key isn't shown while it is
// pasted, is never printed or kept in a file that stays, and must be a test-mode key: a live one is
// refused before anything is asked of Stripe.
//
// 1. Reads the paid plans from the production database's own price list (migration 0021), so Stripe can't
//    ask for another amount than the plans page shows.
// 2. Makes the prices, the customer portal's settings and a new webhook endpoint (scripts/stripe-objects.ts).
// 3. Gives the Worker STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in one change, through a file in a new
//    private folder that is deleted at once. Cloudflare's output is masked before it is shown.
// 4. Removes the webhook endpoints that earlier runs made for the same address.
//
// Running it again is safe, and is how a key is replaced. If it stops halfway, run it again: the prices
// and settings it made are found, and the webhook endpoint is made anew.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import Stripe from "stripe";
import { deployedEnvironment } from "../environments.ts";
import { isTestKey, paymentErrorKind } from "../src/billing/stripe.ts";
import { connectAsOwner } from "./owner-url.ts";
import { CfError, runCf } from "./run-cf.ts";
import { type PaidPlan, removeEndpoints, setUpStripe } from "./stripe-objects.ts";

const environment = deployedEnvironment(process.argv[2]);

/** Asks a question in this terminal and reads the answer without showing it. */
async function hiddenAnswer(question: string): Promise<string> {
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: nowhere, terminal: true });
  process.stdout.write(question);
  try {
    return (await lines.question("")).trim();
  } finally {
    lines.close();
    process.stdout.write("\n");
  }
}

/** The paid plans, the smallest first, from the database the server reads them from. */
async function paidPlans(): Promise<PaidPlan[]> {
  const owner = await connectAsOwner("DATABASE_OWNER_URL");
  try {
    const { rows } = await owner.query<PaidPlan>(
      `SELECT name, monthly_price_cents AS "priceCents", price_lookup_key AS "lookupKey"
         FROM public.plans WHERE price_lookup_key IS NOT NULL ORDER BY rank`,
    );
    return rows;
  } finally {
    await owner.end();
  }
}

/** Sets the Worker's two Stripe secrets in one change, so it never holds one without the other. */
async function giveToWorker(values: Record<"STRIPE_SECRET_KEY" | "STRIPE_WEBHOOK_SECRET", string>): Promise<void> {
  const secrets = Object.fromEntries(Object.entries(values).map(([name, text]) => [name, { name, text, type: "secret_text" }]));
  const folder = mkdtempSync(join(tmpdir(), "stockroom-stripe-"));
  const file = join(folder, "secrets.json");
  try {
    writeFileSync(file, JSON.stringify({ secrets }), { mode: 0o600 });
    await runCf(["workers", "secrets", "bulk-edit", "--worker", environment.workerName, "--file", file]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The secrets this run has seen, so that no message can show one. */
const seen: string[] = [];
const masked = (text: string) => seen.reduce((out, value) => out.split(value).join("***"), text);

try {
  const plans = await paidPlans();
  const key = await hiddenAnswer("Paste your Stripe TEST secret key (sk_test_… or rkcs_test_…), then press Enter. It isn't shown: ");
  if (key !== "") seen.push(key);
  if (!isTestKey(key)) {
    throw new Error(
      "That isn't a Stripe test key, so nothing was changed. The secret key of a test account starts with sk_test_ or " +
        "rkcs_test_. Never use a live key here.",
    );
  }
  const stripe = new Stripe(key, { timeout: 20_000, maxNetworkRetries: 2, telemetry: false });
  const { signingSecret, oldEndpoints, done } = await setUpStripe(stripe, plans, environment.betterAuthUrl);
  seen.push(signingSecret);
  for (const line of done) console.log(line);
  await giveToWorker({ STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: signingSecret });
  console.log(`${environment.workerName} has both Stripe secrets. Neither was printed.`);
  await removeEndpoints(stripe, oldEndpoints);
  if (oldEndpoints.length > 0) console.log(`Removed ${oldEndpoints.length} older webhook endpoint(s) for the same address.`);
  console.log(`Done. Open ${environment.betterAuthUrl}/plans to try a test payment (BILLING.md).`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Stopped (${paymentErrorKind(error)}): ${masked(message)}`);
  if (error instanceof CfError) {
    console.error(masked(error.output).trim().slice(-1_500));
    console.error("Is cf signed in to the right account, and is the Worker deployed (npm run secrets:production)?");
  }
  console.error("Running it again is safe.");
  process.exitCode = 1;
}
