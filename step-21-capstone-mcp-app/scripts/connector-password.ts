// npm run db:connector (the dev branch: writes .env), and npm run db:connector:staging or :production (that
// environment's Hyperdrive configuration, created or updated through cf).
//
// Gives the connector role a login with a new random password, then hands that password to whatever the Worker's
// HYPERDRIVE binding reads. Neither the password nor an address with it in is ever printed.
//
// A Hyperdrive request holds the password, so the person who owns the account runs the staging and production forms in
// their own terminal, and no assistant sees what goes through it. The script prints only the configuration's ID, which
// belongs in environments.ts and is not a secret.
//
// The password commits first, because Hyperdrive tests the login before it saves. So if the Hyperdrive step then fails,
// the live server can't reach the database until this script succeeds, and the script says so. Running it again makes a
// new password, and the old one stops working.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type pg from "pg";
import {
  CONNECTOR_ROLE,
  LOCAL_HYPERDRIVE_VARIABLE,
  hyperdriveCreateBody,
  hyperdriveEditBody,
  localConnectionString,
  newPassword,
  passwordStatement,
  replaceEnvLine,
  withoutPassword,
} from "../db/connector.ts";
import { maskSecrets } from "../db/mask.ts";
import { type Environment, NOT_CREATED, deployedEnvironment } from "../environments.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";
import { CfError, jsonIn, runCf } from "./run-cf.ts";

const mode = process.argv[2];
if (mode !== "--local-env" && mode !== "--hyperdrive") {
  console.error("Say where the password goes: --local-env (.env) or --hyperdrive staging|production (that environment's configuration).");
  process.exit(1);
}
/** The environment whose Hyperdrive configuration changes, checked before anything else does. */
const environment: Environment | undefined = mode === "--hyperdrive" ? deployedEnvironment(process.argv[3]) : undefined;

/** Writes the local address into .env, keeping every other line. */
function writeLocalEnv(url: string, password: string): void {
  if (!existsSync(".env")) throw new Error(".env is missing. Write DATABASE_OWNER_URL into it first, as .env.example shows.");
  const text = readFileSync(".env", "utf8");
  writeFileSync(".env", replaceEnvLine(text, LOCAL_HYPERDRIVE_VARIABLE, localConnectionString(url, password)));
}

/** Creates the configuration, or gives the existing one the new password, and returns its ID. */
async function storeInHyperdrive(target: Environment, url: string, password: string): Promise<string> {
  if (target.hyperdrive !== NOT_CREATED) {
    await runCf(["hyperdrive", "edit", target.hyperdrive, "--body", hyperdriveEditBody(url, password)]);
    return target.hyperdrive;
  }
  const output = await runCf(["hyperdrive", "create", "--body", hyperdriveCreateBody(target.workerName, url, password)]);
  // cf prints the new configuration as JSON, on its own or under `result`. The API never sends the password back.
  const parsed = jsonIn(output) as { id?: unknown; result?: { id?: unknown } } | undefined;
  const created = parsed?.id ?? parsed?.result?.id;
  if (typeof created !== "string" || !/^[0-9a-f]{32}$/.test(created)) {
    throw new Error(`cf created ${target.workerName}, but its ID wasn't found in the output.`);
  }
  return created;
}

let client: pg.Client | undefined;
let password: string | undefined;
let committed = false;
try {
  const url = ownerUrl();
  client = await connectAsOwner();
  const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [CONNECTOR_ROLE]);
  if (role.rowCount === 0) throw new Error(`${CONNECTOR_ROLE} doesn't exist yet. Run the migrations first: the first one makes it.`);
  password = newPassword();
  // One statement, so it commits on its own.
  await client.query(passwordStatement(password));
  committed = true;
  if (environment === undefined) {
    writeLocalEnv(url, password);
    console.log(`${CONNECTOR_ROLE} has a new password, and .env has the address with it (${LOCAL_HYPERDRIVE_VARIABLE}). Neither was printed.`);
  } else {
    const id = await storeInHyperdrive(environment, url, password);
    console.log(`${environment.workerName}: Hyperdrive configuration ${id}, caching off, has the new password.`);
    if (environment.hyperdrive === NOT_CREATED) console.log(`  New: environments.ts needs ${id} as this environment's hyperdrive ID.`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(maskSecrets(password === undefined ? message : withoutPassword(message, password)));
  if (error instanceof CfError && password !== undefined) {
    console.error(maskSecrets(withoutPassword(error.output, password)).trim().slice(-1_500));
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
