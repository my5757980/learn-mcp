// npm run db:reader (the dev branch: writes .dev.vars) and npm run db:reader:live (the step-05
// branch: sets the Worker's DATABASE_URL secret). contracts/db-scripts.md.
//
// Gives stockroom_reader (migration 0006) a login with a new random password, and hands the Worker
// a connection string as that account. Neither the password nor the connection string is ever
// printed. The password change commits only after the string is stored, so a failure leaves the
// old password working. Running it again replaces the password, and the old one stops working.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";

const mode = process.argv[2];
if (mode !== "--dev-vars" && mode !== "--secret") {
  console.error("Say where the connection string goes: --dev-vars (.dev.vars) or --secret (the Worker's secret).");
  process.exit(1);
}

/** The reader's URL: the owner's database, through Neon's pooled host, with TLS fully checked. */
function readerUrl(password: string): string {
  const url = new URL(ownerUrl());
  url.username = "stockroom_reader";
  url.password = password;
  // Neon's pooled host adds -pooler to the endpoint, as in ep-name-123-pooler.region.aws.neon.tech.
  // A Worker opens a new connection on every call, which is what the pooler is for.
  url.hostname = url.hostname.replace(/^(ep-[a-z0-9-]+?)(-pooler)?\.(.+\.neon\.tech)$/, "$1-pooler.$3");
  // verify-full: TLS with the certificate and host name checked (see verifiedTls in owner-url.ts).
  url.search = "?sslmode=verify-full";
  return url.toString();
}

function writeDevVars(databaseUrl: string): void {
  if (!existsSync(".dev.vars")) throw new Error(".dev.vars is missing. Copy .dev.vars.example to .dev.vars first.");
  const lines = readFileSync(".dev.vars", "utf8").split(/\r?\n/);
  const line = `DATABASE_URL=${databaseUrl}`;
  const at = lines.findIndex((existing) => existing.startsWith("DATABASE_URL="));
  if (at >= 0) lines[at] = line;
  else lines.splice(lines[lines.length - 1] === "" ? lines.length - 1 : lines.length, 0, line);
  writeFileSync(".dev.vars", lines.join("\n"));
}

/** Pipes the URL into `wrangler secret put`, which reads a piped value instead of prompting. */
function putSecret(databaseUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // One fixed command string, so the shell (needed for npx on Windows) gets no input of ours.
    const child = spawn("npx wrangler secret put DATABASE_URL", { shell: true, stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`wrangler secret put failed (exit ${code}).`))));
    child.stdin.end(`${databaseUrl}\n`);
  });
}

let client: pg.Client | undefined;
try {
  client = await connectAsOwner();
  const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_reader'");
  if (role.rowCount === 0) {
    throw new Error("stockroom_reader doesn't exist yet. Run the migrations first: migration 0006 creates it.");
  }
  const password = randomBytes(32).toString("base64url");
  await client.query("BEGIN");
  // ALTER ROLE takes no $1 parameters, so the password goes in as an escaped literal. It must be
  // the password itself: Neon refuses a pre-hashed one ("Neon only supports being given plaintext
  // passwords"), so the SCRAM hash Postgres recommends sending can't be used here.
  await client.query(`ALTER ROLE stockroom_reader LOGIN PASSWORD ${client.escapeLiteral(password)}`);
  try {
    if (mode === "--dev-vars") writeDevVars(readerUrl(password));
    else await putSecret(readerUrl(password));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  await client.query("COMMIT");
  console.log(
    mode === "--dev-vars"
      ? "stockroom_reader has a new password, and its connection string is in .dev.vars as DATABASE_URL. Neither was printed."
      : "stockroom_reader has a new password, and its connection string is the Worker's DATABASE_URL secret. Neither was printed.",
  );
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
