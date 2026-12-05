import { env } from "cloudflare:workers";
import pg from "pg";

// Direct database access for the tests, as the throwaway server's owner (test/global-setup.ts).
// The Worker itself never connects this way: it uses DATABASE_URL, the read-only role. These
// helpers set up data and check the database's own rules.
//
// The test Postgres is shared by every test file and every run, unlike D1, which Vitest gives each
// file fresh. So a test that writes uses a new company from uniqueOrgId(), or changes rows inside
// a transaction it rolls back.

/** A client on the test server as its owner, on `database`. Close it with `end()`. */
export async function ownerClient(database = "stockroom_test"): Promise<pg.Client> {
  const url = new URL(env.TEST_OWNER_DATABASE_URL);
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on("error", () => {}); // a drop fails the next query instead of crashing the test file
  await client.connect();
  return client;
}

/** Runs `fn` inside a transaction and always rolls it back, so the shared data stays as it was. */
export async function inRolledBackTransaction<T>(client: pg.Client, fn: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    return await fn();
  } finally {
    await client.query("ROLLBACK");
  }
}

/** An empty database of its own, for tests that run migrations. Call `drop()` when done. */
export async function scratchDatabase(): Promise<{ client: pg.Client; drop: () => Promise<void> }> {
  // test/global-setup.ts drops any scratch_ database an interrupted run left behind.
  const name = `scratch_${randomHex(8)}`;
  const admin = await ownerClient();
  await admin.query(`CREATE DATABASE ${name}`);
  const client = await ownerClient(name);
  return {
    client,
    async drop() {
      await client.end().catch(() => {});
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

/** A new company ID, such as `seed-3fa94c1b`, which matches ID_PATTERN in src/tenant.ts. */
export function uniqueOrgId(prefix: string): string {
  return `${prefix}-${randomHex(8)}`;
}

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(length / 2)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, length);
}
