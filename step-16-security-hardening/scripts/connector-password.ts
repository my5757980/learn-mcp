// npm run db:connector (the step-16-dev branch: writes .env) and npm run db:connector:live (the
// step-16 branch: creates or updates the Hyperdrive configurations). contracts/db-scripts.md.
//
// Gives stockroom_app (migration 0007) a login with a new random password, then hands that
// password to whatever each binding reads, for every tenant database (db/connector.ts,
// TENANT_TARGETS): the local connection strings in .env, or the Hyperdrive configurations. The role
// belongs to the Neon branch, so one password serves the shared database and tenant_saffron. Neither
// the password nor a connection string is ever printed.
//
// The password commits first, because Hyperdrive tests the login before it saves. So if a
// Hyperdrive step then fails, the live server can't reach that database until this script
// succeeds, and it says which one. Running it again replaces the password, and the old one stops
// working.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type pg from "pg";
import {
  CONNECTOR_ROLE,
  type OwnerVariable,
  TENANT_TARGETS,
  type TenantTarget,
  hyperdriveCreateArgs,
  hyperdriveIdIn,
  hyperdriveUpdateArgs,
  newPassword,
  passwordStatement,
  withLocalLines,
  withoutPassword,
} from "../db/connector.ts";
import { maskSecrets } from "../db/mask.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";

/** The ID wrangler.jsonc holds for a configuration that doesn't exist yet. */
const PLACEHOLDER_ID = "00000000000000000000000000000000";

const mode = process.argv[2];
if (mode !== "--local-env" && mode !== "--hyperdrive") {
  console.error("Say where the password goes: --local-env (.env) or --hyperdrive (the Hyperdrive configurations).");
  process.exit(1);
}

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

/**
 * Runs Wrangler with Node on its own script, without a shell, so no argument passes through a
 * shell. Its output is captured, never shown, because it may repeat the password.
 */
function runWrangler(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve(output) : reject(new WranglerError(output, code))));
  });
}

// The field is declared on its own line, because Node runs this file by stripping its types, and
// that can't turn a constructor parameter into a field.
class WranglerError extends Error {
  readonly output: string;
  constructor(output: string, code: number | null) {
    super(`Wrangler failed (exit ${code}).`);
    this.output = output;
  }
}

/** Creates one database's configuration, or updates its password, and returns its ID. */
async function storeInHyperdrive(target: TenantTarget, url: string, password: string): Promise<string> {
  const id = hyperdriveIdIn(readFileSync("wrangler.jsonc", "utf8"), target.binding);
  if (id === undefined) throw new Error(`wrangler.jsonc has no ${target.binding} binding with a 32-character ID.`);
  if (id !== PLACEHOLDER_ID) {
    await runWrangler(hyperdriveUpdateArgs(id, password));
    return id;
  }
  const output = await runWrangler(hyperdriveCreateArgs(target.configName, url, password));
  // Wrangler prints "✅ Created new Hyperdrive PostgreSQL config: <id>".
  const created = /Created new Hyperdrive \w+ config: ([0-9a-f]{32})/.exec(output)?.[1];
  if (created === undefined) throw new Error(`Wrangler created ${target.configName}, but its ID wasn't found in the output.`);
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
    for (const target of TENANT_TARGETS) {
      current = target;
      const id = await storeInHyperdrive(target, urls[target.ownerVariable], password);
      console.log(`${target.configName}: Hyperdrive configuration ${id}, caching disabled, has the new password.`);
      if (hyperdriveIdIn(readFileSync("wrangler.jsonc", "utf8"), target.binding) === PLACEHOLDER_ID) {
        console.log(`  Put ${id} into wrangler.jsonc as the ${target.binding} binding's ID.`);
      }
    }
    current = undefined;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(maskSecrets(password === undefined ? message : withoutPassword(message, password)));
  if (error instanceof WranglerError && password !== undefined) {
    console.error(maskSecrets(withoutPassword(error.output, password)).trim().slice(-1_500));
  }
  if (current !== undefined) console.error(`It stopped at ${current.configName} (${current.binding}).`);
  if (committed) {
    console.error(
      `${CONNECTOR_ROLE}'s password has already changed, so whatever used the old one can't connect until this script succeeds. Running it again is safe.`,
    );
  }
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
