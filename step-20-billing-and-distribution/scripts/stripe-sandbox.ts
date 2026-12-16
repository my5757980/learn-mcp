// Step 20: a Stripe test account for somebody who has none, for example where Stripe doesn't open accounts yet
// (BILLING.md, "Setting up Stripe"). Stripe's own command-line tool makes one at once, from an email address
// alone. It is called a sandbox, and it ends after 7 days.
//
// The tool prints the sandbox's secret key and also saves it in its settings file. Neither stays here: the
// output is read and never shown, and the settings file is a private one that is removed at once. With the
// usual file the tool would make no second sandbox after the first one ended, because it finds the old key
// there and opens the dashboard instead.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { isTestKey } from "../src/billing/stripe.ts";
import { withPrivateFolder } from "./private-file.ts";

/** The release of Stripe's tool that this was tried with. */
const STRIPE_TOOL = "@stripe/cli@1.56.4";

/** How long the tool may take. It solves a small puzzle for Stripe first, and the first run downloads it. */
const TIME_LIMIT_MS = 180_000;

/** What the tool said, for an error: without anything that looks like a key, a link, an account or an email address. */
const saidBy = (output: string) =>
  output
    .replace(/<[^>]*>/g, " ")
    .replace(/\S*(?:_test_|_live_|acct_|:\/\/|@)\S*/g, "***")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-300);

/** An email address without any character that a command line could read as something else. */
const EMAIL = /^[A-Za-z0-9][A-Za-z0-9._+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

/** A new test account. */
export interface Sandbox {
  /** Never to be printed. */
  secretKey: string;
  /** The day it ends, as YYYY-MM-DD. */
  endsOn: string;
}

/** Makes a sandbox for an email address, which Stripe gets. A test passes its own `run`. */
export async function makeSandbox(email: string, run = runStripeTool): Promise<Sandbox> {
  if (!EMAIL.test(email)) throw new Error("That isn't an email address, so no test account was made.");
  const output = await withPrivateFolder((folder) =>
    run(["sandbox", "create", "--non-interactive", "--email", email, "--config", join(folder, "config.toml")]),
  );
  const [key] = /"secret_key":\s*"[^"]+"/.exec(output) ?? [];
  const secretKey = key?.split('"')[3] ?? "";
  if (!isTestKey(secretKey)) throw new Error(`Stripe's tool made no test account. Try again in a few minutes. It said: ${saidBy(output)}`);
  const [endsOn] = /\d{4}-\d{2}-\d{2}/.exec(output) ?? ["the 7th day from now"];
  return { secretKey, endsOn };
}

/** Runs Stripe's tool through npm, which `npm run` names in npm_execpath, and gives everything it printed. */
function runStripeTool(args: string[]): Promise<string> {
  const npm = process.env.npm_execpath;
  if (npm === undefined) throw new Error("Start this with npm run stripe:setup:production.");
  // A key in the environment would make the tool use that account instead of making a new one.
  const { STRIPE_API_KEY: _unused, ...env } = process.env;
  return new Promise((resolve, reject) => {
    const tool = spawn(process.execPath, [npm, "exec", "--yes", `--package=${STRIPE_TOOL}`, "--", "stripe", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      timeout: TIME_LIMIT_MS,
      env: { ...env, STRIPE_CLI_TELEMETRY_OPTOUT: "1" },
    });
    let output = "";
    tool.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    tool.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    tool.on("error", reject);
    // A tool that stopped early made no account: without a key in the output, makeSandbox says so.
    tool.on("close", () => resolve(output));
  });
}
