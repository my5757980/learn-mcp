/// <reference types="@cloudflare/vitest-plugin/types" />

// Bindings that exist only in the tests (vitest.config.ts), added to the Worker's Env type.
declare namespace Cloudflare {
  interface Env {
    /** The D1 migrations, read from migrations/ in Node and applied by test/setup.ts. */
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
    /** The Neon migrations from db/migrations/, read in Node, so a test can run one on a scratch database. */
    TEST_PG_MIGRATIONS: { name: string; sql: string }[];
    /** The throwaway test server's owner login (trust, no password), for setup and rules tests only. */
    TEST_OWNER_DATABASE_URL: string;
    /** matrix_writer's login (trust, no password): may change the company tables, with no bypass. */
    TEST_MATRIX_DATABASE_URL: string;
  }
}
