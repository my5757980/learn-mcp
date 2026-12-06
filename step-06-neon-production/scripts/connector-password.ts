// npm run db:connector (the step-06-dev branch: writes .env) and npm run db:connector:live (the
// step-06 branch: creates or updates the Hyperdrive configuration). contracts/db-scripts.md.
//
// Gives stockroom_app (migration 0007) a login with a new random password, then hands that
// password to whatever the HYPERDRIVE binding reads: the local connection string in .env, or the
// Hyperdrive configuration. Neither the password nor a connection string is ever printed.
//
// The password commits first, because Hyperdrive tests the login before it saves. So if the
// Hyperdrive step then fails, the live server can't reach Neon until this script succeeds, and it
// says so. Running it again replaces the password, and the old one stops working.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type pg from "pg";
import {
  CONNECTOR_ROLE,
  LOCAL_HYPERDRIVE_VARIABLE,
  localConnectionString,
  newPassword,
  passwordStatement,
  replaceEnvLine,
} from "../db/connector.ts";
import { maskSecrets } from "../db/mask.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";

/** The Hyperdrive configuration's name, and the ID wrangler.jsonc holds until it exists. */
const CONFIG_NAME = "learn-mcp-step-06";
const PLACEHOLDER_ID = "00000000000000000000000000000000";

const mode = process.argv[2];
if (mode !== "--local-env" && mode !== "--hyperdrive") {
  console.error("Say where the password goes: --local-env (.env) or --hyperdrive (the Hyperdrive configuration).");
  process.exit(1);
}

/** Writes the local connection string into .env, keeping every other line. */
function writeLocalEnv(password: string): void {
  if (!existsSync(".env")) throw new Error(".env is missing. Write DATABASE_OWNER_URL into it first, as quickstart.md shows.");
  const text = readFileSync(".env", "utf8");
  writeFileSync(".env", replaceEnvLine(text, LOCAL_HYPERDRIVE_VARIABLE, localConnectionString(ownerUrl(), password)));
}

/** The Hyperdrive ID in wrangler.jsonc: the placeholder until the configuration exists. */
function hyperdriveId(): string {
  const config = readFileSync("wrangler.jsonc", "utf8");
  const id = /"hyperdrive"\s*:\s*\[[^\]]*?"id"\s*:\s*"([0-9a-f]{32})"/.exec(config)?.[1];
  if (id === undefined) throw new Error("wrangler.jsonc has no HYPERDRIVE binding with a 32-character ID.");
  return id;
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

/** Creates the configuration, or updates its password, and returns its ID. */
async function storeInHyperdrive(password: string): Promise<string> {
  const id = hyperdriveId();
  if (id !== PLACEHOLDER_ID) {
    await runWrangler(["hyperdrive", "update", id, "--origin-password", password, "--caching-disabled"]);
    return id;
  }
  const owner = new URL(ownerUrl());
  const output = await runWrangler([
    "hyperdrive",
    "create",
    CONFIG_NAME,
    // The direct host, never -pooler: Hyperdrive does the pooling itself (research R2).
    "--origin-host",
    owner.hostname,
    "--origin-port",
    "5432",
    "--database",
    decodeURIComponent(owner.pathname.slice(1)),
    "--origin-user",
    CONNECTOR_ROLE,
    "--origin-password",
    password,
    "--caching-disabled",
  ]);
  // Wrangler prints "✅ Created new Hyperdrive PostgreSQL config: <id>".
  const created = /Created new Hyperdrive \w+ config: ([0-9a-f]{32})/.exec(output)?.[1];
  if (created === undefined) throw new Error("Wrangler created the configuration but its ID wasn't found in the output.");
  return created;
}

/** Wrangler's output with the password, and the user and password of any connection string, hidden. */
function masked(text: string, password: string): string {
  return maskSecrets(text.split(password).join("***")).trim().slice(-1_500);
}

let client: pg.Client | undefined;
let password: string | undefined;
let committed = false;
try {
  client = await connectAsOwner();
  const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [CONNECTOR_ROLE]);
  if (role.rowCount === 0) {
    throw new Error(`${CONNECTOR_ROLE} doesn't exist yet. Run the migrations first: migration 0007 creates it.`);
  }
  password = newPassword();
  // One statement, so it commits on its own.
  await client.query(passwordStatement(password));
  committed = true;

  if (mode === "--local-env") {
    writeLocalEnv(password);
    console.log(`${CONNECTOR_ROLE} has a new password, and .env has the local connection string as ${LOCAL_HYPERDRIVE_VARIABLE}. Neither was printed.`);
  } else {
    const id = await storeInHyperdrive(password);
    console.log(`${CONNECTOR_ROLE} has a new password, stored in the Hyperdrive configuration ${id} (${CONFIG_NAME}), caching disabled.`);
    if (hyperdriveId() === PLACEHOLDER_ID) console.log(`Put ${id} into wrangler.jsonc, in place of the placeholder ID.`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(maskSecrets(password === undefined ? message : message.split(password).join("***")));
  if (error instanceof WranglerError && password !== undefined) console.error(masked(error.output, password));
  if (committed) {
    console.error(
      `${CONNECTOR_ROLE}'s password has already changed, so whatever used the old one can't connect until this script succeeds. Run it again.`,
    );
  }
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
