/// <reference types="@cloudflare/vitest-plugin/types" />

// Bindings that exist only in the tests (vitest.config.ts), added to the Worker's Env type.
declare namespace Cloudflare {
  interface Env {
    /** The D1 migrations, read from migrations/ in Node and applied by test/setup.ts. */
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
