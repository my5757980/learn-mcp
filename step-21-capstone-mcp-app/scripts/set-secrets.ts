// npm run secrets:staging and secrets:production: an environment's first deploy, which brings its two secrets along.
// cloudflare.config.ts declares them, so cf refuses to deploy a Worker that has none.
//
// BETTER_AUTH_SECRET and CONFIRM_STATE_KEY are 32 new random bytes each, made here, so no two environments share one.
// They go to cf in a private file that is deleted when the deploy ends, whether it worked or not (private-file.ts), and
// they are never printed: cf's output is masked first. The learner runs this in a terminal of their own, so no secret
// passes through a chat.
//
// It runs once for each environment. A new BETTER_AUTH_SECRET would make the keys that sign the access tokens, which
// Better Auth keeps encrypted in D1, unreadable. So when the Worker has its secrets already, this stops. Changing one on
// purpose is a step of its own (RELEASE.md).
import { randomBytes } from "node:crypto";
import { deployedEnvironment } from "../environments.ts";
import { SERVER_VERSION } from "../src/version.ts";
import { withPrivateFile } from "./private-file.ts";
import { CfError, runCf } from "./run-cf.ts";

const mode = process.argv[2];
const environment = deployedEnvironment(mode);

/** `text` with every copy of each value replaced by ***. */
function masked(text: string, values: string[]): string {
  return values.reduce((out, value) => out.split(value).join("***"), text);
}

// 1. Has this environment's Worker got its secrets already?
let existing = "";
try {
  existing = await runCf(["workers", "secrets", "list", "--worker", environment.workerName]);
} catch (error) {
  const output = error instanceof CfError ? error.output : String(error);
  // A Worker that doesn't exist yet has no secrets, and this deploy is for it.
  if (!/not found|does not exist|10007/i.test(output)) {
    console.error(`Couldn't read the names of ${environment.workerName}'s secrets: ${output.slice(-600)}`);
    console.error("Is cf signed in? Run npx cf auth login, then try again.");
    process.exit(1);
  }
}
if (existing.includes("BETTER_AUTH_SECRET") || existing.includes("CONFIRM_STATE_KEY")) {
  console.error(`${environment.workerName} has its secrets already, so nothing was changed.`);
  console.error(`Deploy it with npm run deploy:${mode}. Changing a secret is a step of its own (RELEASE.md).`);
  process.exit(1);
}

// 2. The first deploy, with both new values.
const secrets = { BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"), CONFIRM_STATE_KEY: randomBytes(32).toString("base64url") };
try {
  console.log(`Deploying ${environment.workerName} (${mode}) for the first time, with its two new secrets. This takes a minute.`);
  const message = `v${SERVER_VERSION}: first deploy, with secrets of its own`;
  const output = await withPrivateFile(secrets, (file) =>
    runCf(["deploy", "--mode", mode as string, "--no-provision", "--secrets-file", file, "--tag", `v${SERVER_VERSION}`, "--message", message]),
  );
  console.log(masked(output, Object.values(secrets)));
  console.log(`Done: ${environment.workerName} is deployed, with BETTER_AUTH_SECRET and CONFIRM_STATE_KEY set.`);
} catch (error) {
  const output = error instanceof CfError ? error.output : String(error);
  console.error(masked(output, Object.values(secrets)).slice(-2000));
  console.error("The deploy failed, so the secrets weren't set. Fix the cause above, then run this again.");
  process.exitCode = 1;
}
