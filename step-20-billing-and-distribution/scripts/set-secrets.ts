// npm run secrets:production (step 18; step 20 has no staging, specs/step-18-deploy-and-test/
// spec.md US2): an environment's first deploy, carrying its secrets. cloudflare.config.ts declares them
// with bindings.secret(), so cf refuses to deploy a Worker that lacks one, and the first deploy must
// bring them all (`cf deploy --secrets-file`).
//
// BETTER_AUTH_SECRET and CONFIRM_STATE_KEY are 32 new random bytes each, made here and different in every
// environment and step, so no two share a key. They go into a file in a new private temporary folder,
// which cf reads, and the folder is deleted when the deploy ends, whether it worked or not. Neither value
// is ever printed: cf's output is masked before it is shown. The learner runs this in their own
// terminal (docs/cloudflare-cli-with-your-agent.md), so no secret passes through a chat.
//
// Step 20: the two Stripe secrets start as the placeholder of .dev.vars.example. With it the server counts
// usage and enforces the limits, and says that payments aren't set up. `npm run stripe:setup:production`
// (scripts/stripe-setup.ts) puts in the real ones.
//
// It runs only once per environment. A new BETTER_AUTH_SECRET would make the token-signing keys
// that Better Auth keeps encrypted in D1 unreadable, so if the Worker already has its secrets, this
// stops; a deliberate rotation is a separate decision (RELEASE.md).
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deployedEnvironment } from "../environments.ts";
import { CfError, runCf } from "./run-cf.ts";

const mode = process.argv[2];
const environment = deployedEnvironment(mode);

/** Every copy of each value in `text` replaced by ***. */
function masked(text: string, values: string[]): string {
  return values.reduce((out, value) => out.split(value).join("***"), text);
}

// 1. Has this environment's Worker got its secrets already?
let existing = "";
try {
  existing = await runCf(["workers", "secrets", "list", "--worker", environment.workerName]);
} catch (error) {
  const output = error instanceof CfError ? error.output : String(error);
  // A Worker that doesn't exist yet has no secrets: that is the first deploy this script is for.
  if (!/not found|does not exist|10007/i.test(output)) {
    console.error(`Couldn't read ${environment.workerName}'s secret names: ${output.slice(-600)}`);
    console.error("Is cf signed in? Run npx cf auth login, then try again.");
    process.exit(1);
  }
}
if (existing.includes("BETTER_AUTH_SECRET") || existing.includes("CONFIRM_STATE_KEY")) {
  console.error(`${environment.workerName} has its secrets already, so nothing was changed.`);
  console.error("Deploy it with npm run deploy:" + mode + ". Rotating a secret is a separate step (RELEASE.md).");
  process.exit(1);
}

// 2. The first deploy, with both new values in a private file that is always deleted.
// The release number tags the Worker version, as every deploy does (scripts/deploy.ts, RELEASE.md).
const version = (JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { version: string }).version;
const values = { BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"), CONFIRM_STATE_KEY: randomBytes(32).toString("base64url") };
/** Not secret: they say "not set up" to the server (paymentsReady in src/billing/stripe.ts). */
const placeholders = { STRIPE_SECRET_KEY: "change-me", STRIPE_WEBHOOK_SECRET: "change-me" };
const folder = mkdtempSync(join(tmpdir(), "stockroom-secrets-"));
const file = join(folder, "secrets.json");
try {
  writeFileSync(file, JSON.stringify({ ...values, ...placeholders }), { mode: 0o600 });
  console.log(`Deploying ${environment.workerName} (${mode}) for the first time, with its two new secrets. This takes a minute.`);
  const output = await runCf([
    "deploy",
    "--mode",
    mode as string,
    // Every resource is created beforehand and named in environments.ts, so a missing one fails the
    // deploy instead of being created quietly.
    "--no-provision",
    "--secrets-file",
    file,
    "--tag",
    `v${version}`,
    "--message",
    `v${version}: first deploy, with this environment's own secrets (scripts/set-secrets.ts)`,
  ]);
  console.log(masked(output, Object.values(values)));
  console.log(`Done: ${environment.workerName} is deployed with BETTER_AUTH_SECRET and CONFIRM_STATE_KEY set.`);
  console.log(`Payments aren't set up yet: npm run stripe:setup:${mode} does that (BILLING.md).`);
} catch (error) {
  const output = error instanceof CfError ? error.output : String(error);
  console.error(masked(output, Object.values(values)).slice(-2000));
  console.error("The deploy failed, so the secrets weren't set. Fix the cause above, then run this again.");
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
