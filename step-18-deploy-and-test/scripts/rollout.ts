// npm run rollout:staging and npm run rollout:production (step 18, RELEASE.md): set which Worker
// versions serve an environment's traffic, and how much each gets, with `cf workers deployments
// create --strategy percentage`. The same command is the gradual rollout and the rollback:
//
//   npm run rollout:production -- <new version ID>=10 <current version ID>=90   (10% on the new one)
//   npm run rollout:production -- <new version ID>=100                          (all of it)
//   npm run rollout:production -- <previous version ID>=100                     (rollback)
//
// The version IDs come from npm run versions:<mode>. The shares must be whole numbers adding up to 100.
// Each Durable Object runs one version at a time, so a split moves whole objects, not single requests.
import { deployedEnvironment } from "../environments.ts";
import { runCf, scriptArgs } from "./run-cf.ts";

const [mode, ...shares] = scriptArgs();
const environment = deployedEnvironment(mode);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const versions = shares.map((share) => {
  const [id = "", percent = ""] = share.split("=");
  if (!UUID.test(id) || !/^\d{1,3}$/.test(percent)) {
    console.error(`"${share}" isn't <version ID>=<percent>. Usage: npm run rollout:${mode} -- <version ID>=<percent> ...`);
    process.exit(1);
  }
  return { version_id: id.toLowerCase(), percentage: Number(percent) };
});
const total = versions.reduce((sum, version) => sum + version.percentage, 0);
if (versions.length === 0 || versions.length > 2 || total !== 100 || versions.some((version) => version.percentage === 0)) {
  console.error("Give one or two versions, each above 0%, adding up to 100%.");
  process.exit(1);
}
if (new Set(versions.map((version) => version.version_id)).size !== versions.length) {
  console.error("Each version can be named once.");
  process.exit(1);
}

console.log(`${environment.workerName}: ${versions.map((version) => `${version.version_id} at ${version.percentage}%`).join(", ")}.`);
await runCf(
  ["workers", "deployments", "create", "--worker", environment.workerName, "--strategy", "percentage", "--versions", JSON.stringify(versions)],
  { show: true },
);
