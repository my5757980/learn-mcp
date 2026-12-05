import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { builtinModules } from "node:module";
import { defineConfig } from "vitest/config";
import { readMigrationFiles } from "./scripts/migration-files.ts";

/** The throwaway test Postgres, started by test/global-setup.ts on the same port. */
const PG_PORT = process.env.TEST_PG_PORT ?? "54329";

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
          // The Neon migrations, so a test can run one of them on a scratch database.
          TEST_PG_MIGRATIONS: readMigrationFiles(),
          // Test-only values. The tests call the Worker at this origin, and the secret is a dummy
          // that is never used outside tests: the real ones live in .dev.vars and in
          // `wrangler secret put`, never in the repo.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-never-used-outside-tests-00",
          // The two database URLs are trust logins on the throwaway local server, with no password,
          // so they are not secrets. The Worker connects as the read-only role, as it does on Neon.
          // The owner URL is for test setup and the database-rules tests only.
          DATABASE_URL: `postgresql://stockroom_reader@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
          TEST_OWNER_DATABASE_URL: `postgresql://postgres@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
        },
      },
    })),
  ],
  test: {
    // Runs once, in Node, before any test file: starts the test Postgres (research R6).
    globalSetup: ["./test/global-setup.ts"],
    // pg is CommonJS. Loaded file by file inside workerd, its require("./client") fails on this
    // computer: the plugin's module fallback looks for the file at a path Windows can't open. So
    // Vite pre-bundles it into one ES module first, as Cloudflare's Vitest docs advise for CommonJS
    // packages. Node's built-in modules stay outside the bundle, for workerd's Node.js support to
    // provide. Wrangler bundles pg itself for `wrangler dev` and deploys, so this is for tests only.
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["pg"],
          rolldownOptions: { platform: "node", external: [/^node:/, ...builtinModules] },
        },
      },
    },
    setupFiles: ["./test/setup.ts"],
    // Each test file starts its own workerd, and some tests sign people in through the whole OAuth
    // flow. On a busy laptop the first test in a file once took 6 s, past Vitest's 5 s default.
    testTimeout: 20_000,
    // Setup hooks do the same kind of work. In step 04 one beforeAll that signed two people in
    // passed Vitest's 10 s hook default.
    hookTimeout: 30_000,
  },
});
