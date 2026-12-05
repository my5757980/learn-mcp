import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs every test inside the Workers runtime (workerd), configured from this step's wrangler.jsonc,
// so the tests exercise the same code and bindings that `wrangler deploy` ships.
export default defineConfig({
  plugins: [
    // The async form, because the D1 migrations are read from disk here, in Node.
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          // The sign-in schema, applied inside workerd before each test file (test/setup.ts).
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          // Test-only values. The tests call the Worker at this origin, and the secret is a dummy
          // that is never used outside tests: the real ones live in .dev.vars and in
          // `wrangler secret put`, never in the repo.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-never-used-outside-tests-00",
        },
      },
    })),
  ],
  test: {
    setupFiles: ["./test/setup.ts"],
    // Each test file starts its own workerd, and some tests save 20 to 25 notes through real MCP
    // requests, or sign people in through the whole OAuth flow. On a busy laptop the first test in
    // a file once took 6 s, past Vitest's 5 s default.
    testTimeout: 20_000,
    // Setup hooks do the same kind of work: isolation.test.ts's beforeAll signs two people in
    // through the whole OAuth flow and opens four MCP clients. In one full run on 2026-12-05 it
    // passed Vitest's 10 s hook default, and the file's 6 tests were skipped.
    hookTimeout: 30_000,
  },
});
