// The database owner's address, for the scripts that change the database itself. `node --env-file=.env` loads it for the
// dev branch, `.env.staging` for staging and `.env.production` for production, from files that git ignores. It is never
// printed, and the Worker never sees it: the Worker reaches Neon only through Hyperdrive, as the connector role.
import pg from "pg";

/** The variable the scripts read the owner's address from. */
const OWNER_VARIABLE = "DATABASE_OWNER_URL";

/** The owner's address, or a clear stop when it is missing or goes through Neon's pooler. */
export function ownerUrl(): string {
  const url = process.env[OWNER_VARIABLE]?.trim();
  if (!url) {
    console.error(
      `${OWNER_VARIABLE} is missing. Write it into .env (the dev branch), .env.staging or .env.production without ` +
        "printing it, as .env.example shows.",
    );
    process.exit(1);
  }
  // The migration runner holds a lock for its whole session, so that two runs can't apply the same file twice. Neon's
  // pooler (PgBouncer in transaction mode) has no such locks, so the scripts need the direct host, without -pooler.
  if (URL.canParse(url) && new URL(url).hostname.includes("-pooler.")) {
    console.error(`${OWNER_VARIABLE} goes through Neon's pooler (-pooler in its host). The scripts need the direct address, without --pooled.`);
    process.exit(1);
  }
  return url;
}

/**
 * The same URL, asking for sslmode=verify-full instead of require. Today pg treats require as verify-full: it checks the
 * server's certificate and its name. It warns that pg 9 will check less for require, so asking for verify-full keeps
 * today's checks, and keeps the warning away.
 */
export function verifiedTls(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

/** A connected client as the owner. A dropped connection fails the next query instead of crashing the script. */
export async function connectAsOwner(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: verifiedTls(ownerUrl()), connectionTimeoutMillis: 15_000 });
  client.on("error", () => {});
  await client.connect();
  return client;
}
