import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";
import { readMigrationFiles } from "./scripts/migration-files.ts";

// The git-ignored .env.test may set TEST_PG_PORT (and PG_BIN, for test/global-setup.ts). It is read here too, so the
// bindings and the setup always agree on the port.
if (existsSync(".env.test")) process.loadEnvFile(".env.test");

/** The throwaway test Postgres, started by test/global-setup.ts on the same port. */
const PG_PORT = process.env.TEST_PG_PORT ?? "54339";

/**
 * What the HYPERDRIVE binding reaches in the tests: the throwaway local server, as the connector role. Miniflare
 * refuses a Hyperdrive connection string without a password, so it has a made-up one. The server logs in by trust and
 * never asks for it, so it is not a secret. It is set twice, so that no test can reach Neon even when .env points the
 * binding at a Neon branch for `npm run dev`: here in the process environment, which cloudflare.config.ts reads in test
 * mode, and below in miniflare.hyperdrives, applied over the config's.
 */
const TEST_HYPERDRIVE = `postgresql://stockroom_app:trust-login-never-asks@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`;
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = TEST_HYPERDRIVE;

// Runs every test inside the Workers runtime (workerd), configured from this step's cloudflare.config.ts in its test
// mode, so the tests exercise the same code and bindings that are deployed.
export default defineConfig({
  plugins: [
    // The async form, because the D1 migrations are read from disk here, in Node.
    cloudflareTest(async () => ({
      config: true,
      // No binding reaches Cloudflare from the tests, so they need no network and no login.
      remoteBindings: false,
      miniflare: {
        bindings: {
          // The sign-in schema, applied inside workerd before each test file (test/setup.ts).
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          // The Neon migrations, so that a test can run them on a scratch database.
          TEST_PG_MIGRATIONS: readMigrationFiles(),
          // Test-only values: dummies that are never used outside tests. The real ones live in .dev.vars and in each
          // environment's secrets (scripts/set-secrets.ts), never in the repo.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-never-used-outside-tests-00",
          CONFIRM_STATE_KEY: "test-only-confirm-key-never-used-outside-tests-0",
          // Trust logins on the throwaway local server, with no password, so they are not secrets. The Worker connects
          // through HYPERDRIVE, as on Neon. These are for setting up and for the tests of the database's own rules.
          TEST_OWNER_DATABASE_URL: `postgresql://stockroom_owner@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
          TEST_MATRIX_DATABASE_URL: `postgresql://matrix_writer@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
        },
        hyperdrives: { HYPERDRIVE: TEST_HYPERDRIVE },
      },
    })),
  ],
  test: {
    // The screens' tests and the build's tests run in Node, with a config of their own (vitest.widgets.config.ts).
    exclude: [...configDefaults.exclude, "test/widgets/**", "test/build/**"],
    // Runs once, in Node, before any test file: starts the test Postgres.
    globalSetup: ["./test/global-setup.ts"],
    // pg is CommonJS. Loaded file by file inside workerd, its require("./client") fails on Windows, so Vite bundles it
    // into one ES module first, as Cloudflare's Vitest docs advise for CommonJS packages. Node's built-in modules stay
    // outside the bundle, for workerd's own Node.js support. The Vite plugin bundles pg itself for `cf dev` and the
    // deploys, so this is for the tests only.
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
    // Each test file starts its own workerd, and some tests sign people in through the whole OAuth flow, which takes
    // seconds on a busy laptop.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
