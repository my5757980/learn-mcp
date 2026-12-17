// npm run deploy:staging and deploy:production (RELEASE.md): builds and deploys one environment. The Worker version gets
// the release number from package.json as its tag (v1.0.0), and a message, so a rollback can name it.
//
//   npm run deploy:production -- "What this release changes"
//   npm run deploy:production -- --gradual "What this release changes"
//
// With --gradual the new version is only uploaded, and gets no traffic. `npm run rollout:production` then moves the
// traffic over in steps. Secrets are never passed here: they stay as scripts/set-secrets.ts set them.
import { deployedEnvironment } from "../environments.ts";
import { SERVER_VERSION } from "../src/version.ts";
import { runCf, scriptArgs } from "./run-cf.ts";

const [mode, ...rest] = scriptArgs();
const environment = deployedEnvironment(mode);
const gradual = rest.includes("--gradual");
const message = rest.filter((arg) => arg !== "--gradual").join(" ").trim() || `Release v${SERVER_VERSION}`;

// Every resource is made beforehand and named in environments.ts, so a missing one fails the deploy instead of being
// made quietly.
const command = gradual ? ["workers", "versions", "create"] : ["deploy", "--no-provision"];
console.log(`${environment.workerName}: ${gradual ? "uploading" : "deploying"} v${SERVER_VERSION} (${mode}).`);
await runCf([...command, "--mode", mode as string, "--tag", `v${SERVER_VERSION}`, "--message", message], { show: true });
if (gradual) console.log("Uploaded, with no traffic yet. npm run versions:production shows its ID, for npm run rollout:production (RELEASE.md).");
