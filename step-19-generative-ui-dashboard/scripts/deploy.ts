// npm run deploy:staging and npm run deploy:production (step 18, RELEASE.md): build and deploy one
// environment with `cf deploy --mode <mode>`, tagging the Worker version with the release number from
// package.json (v1.0.0) and a message, so `npm run versions:<mode>` and a rollback can name it.
//
//   npm run deploy:production -- "What this release changes"
//   npm run deploy:production -- --gradual "What this release changes"
//
// With --gradual it only uploads the new version (`cf workers versions create`) and sends it no traffic;
// `npm run rollout:<mode>` then moves traffic to it in steps (RELEASE.md, "Gradual rollout"). A version
// that adds, renames or deletes a Durable Object class or Workflow can't be uploaded that way: deploy it
// whole. Secrets are never passed here: they stay as they are (scripts/set-secrets.ts set them once).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deployedEnvironment } from "../environments.ts";
import { runCf, scriptArgs } from "./run-cf.ts";

const [mode, ...rest] = scriptArgs();
const environment = deployedEnvironment(mode);
const version = (JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { version: string }).version;
const gradual = rest.includes("--gradual");
const message = rest.filter((arg) => arg !== "--gradual").join(" ").trim() || `Release v${version}`;

const command = gradual ? ["workers", "versions", "create"] : ["deploy", "--no-provision"];
console.log(`${environment.workerName}: ${gradual ? "uploading" : "deploying"} v${version} (${mode}).`);
await runCf([...command, "--mode", mode as string, "--tag", `v${version}`, "--message", message], { show: true });
if (gradual) console.log(`Uploaded, with no traffic yet. Next: npm run versions:${mode}, then npm run rollout:${mode} (RELEASE.md).`);
