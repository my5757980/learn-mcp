import { describe, expect, it } from "vitest";
import { ownerClient } from "./helpers/pg";

// The ground every database test stands on: from inside workerd, the pg driver reaches the
// throwaway test server over a TCP socket (research R6). If this fails, fix it before anything
// else, because every other database test would fail for the same reason.

describe("the test database", () => {
  it("answers a query from inside the Workers runtime", async () => {
    const client = await ownerClient();
    try {
      const { rows } = await client.query<{ answer: number; db: string }>(
        "SELECT 1 AS answer, current_database() AS db",
      );
      expect(rows).toEqual([{ answer: 1, db: "stockroom_test" }]);
    } finally {
      await client.end();
    }
  });
});
