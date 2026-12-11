import { env } from "cloudflare:workers";
import pg from "pg";
import { describe, expect, it } from "vitest";

// The Worker reaches Postgres only through the HYPERDRIVE binding (FR-006, FR-007; research R4).
// In the tests, vitest.config.ts points that binding at the throwaway local server, as the
// connector role. So no test can reach Neon, even when .env points the binding at a Neon branch
// for `npm run dev`.

describe("the HYPERDRIVE binding in the tests", () => {
  it("reaches the local test server as stockroom_app, with the role's 5 s timeout", async () => {
    const client = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
    client.on("error", () => {});
    await client.connect();
    try {
      const { rows } = await client.query<{ who: string; db: string; port: string; timeout: string }>(
        `SELECT current_user AS who, current_database() AS db, current_setting('port') AS port,
                current_setting('statement_timeout') AS timeout`,
      );
      // The test server's port, as the global setup started it (54338, or TEST_PG_PORT).
      const port = new URL(env.TEST_OWNER_DATABASE_URL).port;
      expect(rows).toEqual([{ who: "stockroom_app", db: "stockroom_test", port, timeout: "5s" }]);
    } finally {
      await client.end();
    }
  });
});
