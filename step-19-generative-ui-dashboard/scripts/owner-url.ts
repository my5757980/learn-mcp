// The database owner's connection string, for the scripts that change the database
// (contracts/db-scripts.md). `node --env-file=.env` (the step-18-dev branch) or
// `--env-file=.env.staging` or `.env.production` (the step-18-staging or step-18 branch, step 18)
// loads it from a git-ignored file. It is never printed,
// and the Worker never sees it: the Worker reaches Neon only through Hyperdrive, as stockroom_app.
import pg from "pg";

/**
 * The owner connection strings the scripts read (contracts/db-scripts.md): the shared database's
 * (neondb), and the dedicated company's (tenant_saffron), from step 07.
 */
export type OwnerVariable = "DATABASE_OWNER_URL" | "SAFFRON_DATABASE_OWNER_URL";

/** The owner's connection string, or a clear stop when it is missing or goes through Neon's pooler. */
export function ownerUrl(variable: OwnerVariable = "DATABASE_OWNER_URL"): string {
  const url = process.env[variable]?.trim();
  if (!url) {
    console.error(
      `${variable} is missing. Write it into .env (the step-18-dev branch), .env.staging (step-18-staging) ` +
        "or .env.production (step-18) without printing it, as .env.example shows.",
    );
    process.exit(1);
  }
  // The migration runner holds a session-level advisory lock, so that two runs can't apply the
  // same file twice. Neon's pooler (PgBouncer in transaction mode) doesn't support session-level
  // advisory locks, so the scripts need the direct host, the one without -pooler.
  if (URL.canParse(url) && new URL(url).hostname.includes("-pooler.")) {
    console.error(
      `${variable} goes through Neon's pooler (-pooler in its host). The scripts need the direct ` +
        "connection string: leave out --pooled, as quickstart.md shows.",
    );
    process.exit(1);
  }
  return url;
}

/**
 * The same URL, asking for sslmode=verify-full instead of require. Today pg already treats require
 * as verify-full: it checks the server's certificate and host name. It warns that pg 9 will check
 * less for require, so asking for verify-full keeps today's checks, and keeps the warning away.
 */
export function verifiedTls(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

/** A connected client as the owner. A dropped connection fails the next query instead of crashing. */
export async function connectAsOwner(variable: OwnerVariable = "DATABASE_OWNER_URL"): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: verifiedTls(ownerUrl(variable)), connectionTimeoutMillis: 15_000 });
  client.on("error", () => {});
  await client.connect();
  return client;
}
