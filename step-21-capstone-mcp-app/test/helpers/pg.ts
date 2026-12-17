import { env } from "cloudflare:workers";
import pg from "pg";

// Direct database access for the tests (test/global-setup.ts made the roles). The Worker itself never connects this
// way. These helpers set up data and check the database's own rules.
//
// - ownerClient() is stockroom_owner, which stands in for Neon's neondb_owner: it owns the database and isn't a
//   superuser, but it bypasses row-level security, as neondb_owner does.
// - matrixClient() is matrix_writer, which may change every company table and doesn't bypass row-level security.
//
// The test Postgres is shared by every test file, unlike D1, which Vitest gives each file fresh. So a test that writes
// uses a company of its own, with an ID from uniqueId().

/** A client on the test server as its owner, on `database`. Close it with `end()`. */
export async function ownerClient(database = "stockroom_test"): Promise<pg.Client> {
  const url = new URL(env.TEST_OWNER_DATABASE_URL);
  url.pathname = `/${database}`;
  return connected(url.toString());
}

/** A client on the test database as matrix_writer. Close it with `end()`. */
export async function matrixClient(): Promise<pg.Client> {
  return connected(env.TEST_MATRIX_DATABASE_URL);
}

/** A client on the test database as the Worker's own role, through the binding's address. Close it with `end()`. */
export async function appClient(): Promise<pg.Client> {
  return connected(env.HYPERDRIVE.connectionString);
}

async function connected(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString });
  client.on("error", () => {}); // A drop fails the next query instead of crashing the test file.
  await client.connect();
  return client;
}

/** Runs `work` as the owner, and closes the connection whatever happens. */
export async function asOwner<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = await ownerClient();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Runs `work` inside a transaction and always rolls it back, so the shared data stays as it was. */
export async function inRolledBackTransaction<T>(client: pg.Client, work: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    return await work();
  } finally {
    await client.query("ROLLBACK");
  }
}

/** An empty database of its own, for tests that run migrations. Call `drop()` when done. */
export async function scratchDatabase(): Promise<{ client: pg.Client; drop: () => Promise<void> }> {
  // stockroom_owner makes and drops it, and owns it, as neondb_owner owns a Neon branch's database.
  // test/global-setup.ts drops any scratch_ database that an interrupted run left behind.
  const name = `scratch_${randomHex(8)}`;
  const admin = await ownerClient();
  await admin.query(`CREATE DATABASE ${name}`);
  const client = await ownerClient(name);
  return {
    client,
    async drop() {
      await client.end().catch(() => {});
      try {
        await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } catch (error) {
        // FORCE refuses (42501) when an autovacuum worker has just opened the new database, because stockroom_owner may
        // end only its own sessions. A plain DROP stops that worker itself and waits for it.
        if ((error as { code?: string }).code !== "42501") throw error;
        await admin.query(`DROP DATABASE IF EXISTS ${name}`);
      } finally {
        await admin.end();
      }
    },
  };
}

/** A new ID for a company or a person, such as `shop-3fa94c1b`, which matches ID_PATTERN in src/tenant.ts. */
export function uniqueId(prefix: string): string {
  return `${prefix}-${randomHex(8)}`;
}

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(length / 2)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, length);
}
