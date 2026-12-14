// npm run db:connector (the step-18-dev branch: writes .env), and npm run db:connector:staging or
// db:connector:production (the step-18-staging or step-18 branch: creates or updates that
// environment's two Hyperdrive configurations through cf). contracts/db-scripts.md.
//
// Gives stockroom_app (migration 0007) a login with a new random password, then hands that
// password to whatever each binding reads, for every tenant database (db/connector.ts,
// TENANT_TARGETS): the local connection strings in .env, or the Hyperdrive configurations. The role
// belongs to the Neon branch, so one password serves the shared database and tenant_saffron. Neither
// the password nor a connection string is ever printed.
//
// Step 18: a Hyperdrive request holds the password, so the learner runs the staging and production
// forms in their own terminal (docs/cloudflare-cli-with-your-agent.md, Hyperdrive section), and Claude
// never sees it. The script prints only each configuration's ID, which Claude copies into
// environments.ts. Query caching stays off, which cf sets only through the raw request (--body).
//
// The password commits first, because Hyperdrive tests the login before it saves. So if a
// Hyperdrive step then fails, the live server can't reach that database until this script
// succeeds, and it says which one. Running it again replaces the password, and the old one stops
// working.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type pg from "pg";
import {
  CONNECTOR_ROLE,
  type OwnerVariable,
  TENANT_TARGETS,
  type TenantTarget,
  hyperdriveConfigName,
  hyperdriveCreateBody,
  hyperdriveEditBody,
  newPassword,
  passwordStatement,
  withLocalLines,
  withoutPassword,
} from "../db/connector.ts";
import { maskSecrets } from "../db/mask.ts";
import { type Environment, NOT_CREATED, deployedEnvironment } from "../environments.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";
import { CfError, jsonIn, runCf } from "./run-cf.ts";

const mode = process.argv[2];
if (mode !== "--local-env" && mode !== "--hyperdrive") {
  console.error("Say where the password goes: --local-env (.env) or --hyperdrive <staging|production> (that environment's Hyperdrive configurations).");
  process.exit(1);
}
/** The environment whose Hyperdrive configurations change, for --hyperdrive; checked before anything changes. */
const environment: Environment | undefined = mode === "--hyperdrive" ? deployedEnvironment(process.argv[3]) : undefined;

/** Every tenant database's owner connection string, read before anything changes. */
function ownerUrls(): Record<OwnerVariable, string> {
  return {
    DATABASE_OWNER_URL: ownerUrl("DATABASE_OWNER_URL"),
    SAFFRON_DATABASE_OWNER_URL: ownerUrl("SAFFRON_DATABASE_OWNER_URL"),
  };
}

/** Writes both local connection strings into .env, keeping every other line. */
function writeLocalEnv(urls: Record<OwnerVariable, string>, password: string): void {
  if (!existsSync(".env")) throw new Error(".env is missing. Write the owner connection strings into it first, as quickstart.md shows.");
  writeFileSync(".env", withLocalLines(readFileSync(".env", "utf8"), urls, password));
}

/** Creates one database's configuration, or gives an existing one the new password, and returns its ID. */
async function storeInHyperdrive(environment: Environment, target: TenantTarget, url: string, password: string): Promise<string> {
  const id = environment.hyperdrive[target.key];
  if (id !== NOT_CREATED) {
    await runCf(["hyperdrive", "edit", id, "--body", hyperdriveEditBody(url, password)]);
    return id;
  }
  const output = await runCf(["hyperdrive", "create", "--body", hyperdriveCreateBody(hyperdriveConfigName(environment.workerName, target), url, password)]);
  // cf prints the new configuration as JSON (on its own or under result); the API never sends the
  // password back.
  const parsed = jsonIn(output) as { id?: unknown; result?: { id?: unknown } } | undefined;
  const created = parsed?.id ?? parsed?.result?.id;
  if (typeof created !== "string" || !/^[0-9a-f]{32}$/.test(created)) {
    throw new Error(`cf created ${hyperdriveConfigName(environment.workerName, target)}, but its ID wasn't found in the output.`);
  }
  return created;
}

let client: pg.Client | undefined;
let password: string | undefined;
let committed = false;
let current: TenantTarget | undefined;
try {
  const urls = ownerUrls();
  client = await connectAsOwner("DATABASE_OWNER_URL");
  const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [CONNECTOR_ROLE]);
  if (role.rowCount === 0) {
    throw new Error(`${CONNECTOR_ROLE} doesn't exist yet. Run the migrations first: migration 0007 creates it.`);
  }
  password = newPassword();
  // One statement, so it commits on its own.
  await client.query(passwordStatement(password));
  committed = true;
  if (mode === "--local-env") {
    writeLocalEnv(urls, password);
    console.log(
      `${CONNECTOR_ROLE} has a new password, and .env has both local connection strings ` +
        `(${TENANT_TARGETS.map((target) => target.localVariable).join(", ")}). Neither was printed.`,
    );
  } else {
    if (environment === undefined) throw new Error("No environment to store the password in.");
    for (const target of TENANT_TARGETS) {
      current = target;
      const id = await storeInHyperdrive(environment, target, urls[target.ownerVariable], password);
      const name = hyperdriveConfigName(environment.workerName, target);
      console.log(`${name}: Hyperdrive configuration ${id}, caching disabled, has the new password.`);
      if (environment.hyperdrive[target.key] === NOT_CREATED) {
        console.log(`  New: environments.ts needs ${id} as this environment's hyperdrive.${target.key} ID.`);
      }
    }
    current = undefined;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(maskSecrets(password === undefined ? message : withoutPassword(message, password)));
  if (error instanceof CfError && password !== undefined) {
    console.error(maskSecrets(withoutPassword(error.output, password)).trim().slice(-1_500));
  }
  if (current !== undefined && environment !== undefined) {
    console.error(`It stopped at ${hyperdriveConfigName(environment.workerName, current)} (${current.binding}).`);
  }
  if (committed) {
    console.error(
      `${CONNECTOR_ROLE}'s password has already changed, so whatever used the old one can't connect until this script succeeds. Running it again is safe.`,
    );
  }
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
