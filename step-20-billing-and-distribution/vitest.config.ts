import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { configDefaults, defineConfig } from "vitest/config";
import { readMigrationFiles } from "./scripts/migration-files.ts";

// The git-ignored .env.test may set TEST_PG_PORT (and PG_BIN, for test/global-setup.ts). It is read
// here too, so the bindings and the setup always agree on the port.
if (existsSync(".env.test")) process.loadEnvFile(".env.test");

/** The throwaway test Postgres, started by test/global-setup.ts on the same port. */
const PG_PORT = process.env.TEST_PG_PORT ?? "54339";

/**
 * What the HYPERDRIVE binding reaches in the tests: the throwaway local server, as the connector
 * role (research R4). Miniflare refuses a Hyperdrive connection string without a password, so it
 * has a made-up one. The server logs in by trust and never asks for it, so it is not a secret.
 * It is set twice, so that no test can reach Neon even when .env points the binding at a Neon
 * branch for `npm run dev`: here in the process environment, which cloudflare.config.ts reads for
 * its local connection strings in test mode (it never reads .env then), and below in
 * miniflare.hyperdrives, applied over the config's.
 */
const TEST_HYPERDRIVE = `postgresql://stockroom_app:trust-login-never-asks@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`;
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = TEST_HYPERDRIVE;

/**
 * What the HYPERDRIVE_SAFFRON binding reaches in the tests: the dedicated company's own database,
 * stockroom_test_saffron, on the same throwaway server and as the same connector role. It is set
 * twice for the same reason as TEST_HYPERDRIVE.
 */
const TEST_HYPERDRIVE_SAFFRON = `postgresql://stockroom_app:trust-login-never-asks@127.0.0.1:${PG_PORT}/stockroom_test_saffron?sslmode=disable`;
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON = TEST_HYPERDRIVE_SAFFRON;

// Runs every test inside the Workers runtime (workerd), configured from this step's cloudflare.config.ts
// in its test mode (step 18; Vitest passes mode "test"), so the tests exercise the same code and
// bindings that `cf deploy` ships.
export default defineConfig({
  plugins: [
    // The async form, because the D1 migrations are read from disk here, in Node.
    cloudflareTest(async () => ({
      config: true,
      // Step 08: no binding reaches Cloudflare from the tests, so the AI binding is never called and
      // the tests need no network or login (research R4). The test embedder stands in for it.
      remoteBindings: false,
      miniflare: {
        bindings: {
          // The sign-in schema, applied inside workerd before each test file (test/setup.ts).
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          // The Neon migrations, so a test can run one of them on a scratch database.
          TEST_PG_MIGRATIONS: readMigrationFiles(),
          // Test-only values. The tests call the Worker at this origin, and the secret is a dummy
          // that is never used outside tests: the real ones live in .dev.vars and in each environment's
          // secrets (`cf workers secrets update`, scripts/set-secrets.ts), never in the repo.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-never-used-outside-tests-00",
          // Step 16: the confirmations' HMAC key, a dummy as well (src/security/confirm.ts).
          CONFIRM_STATE_KEY: "test-only-confirm-key-never-used-outside-tests-0",
          // Step 20: made-up Stripe keys, in the right shape so payments count as set up. No test reaches
          // Stripe: the payments are a stand-in, and the webhook's events are signed with this secret.
          // Built from parts, so no scanner takes them for real ones.
          STRIPE_SECRET_KEY: ["sk", "test", "MadeUpForTestsOnly"].join("_"),
          STRIPE_WEBHOOK_SECRET: ["whsec", "MadeUpForTestsOnly"].join("_"),
          UPGRADE_LINKS: "on",
          // Step 08: embed with the deterministic test embedder instead of Workers AI (research R4).
          EMBEDDINGS: "test",
          // The database URLs are trust logins on the throwaway local server, with no password, so
          // they are not secrets. The Worker connects through HYPERDRIVE (below), as on Neon. The
          // owner URL (stockroom_owner, which stands in for neondb_owner and isn't a superuser) is
          // for test setup and the database-rules tests only. The matrix URL is matrix_writer,
          // which may change the company tables but doesn't bypass row-level security.
          TEST_OWNER_DATABASE_URL: `postgresql://stockroom_owner@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
          TEST_MATRIX_DATABASE_URL: `postgresql://matrix_writer@127.0.0.1:${PG_PORT}/stockroom_test?sslmode=disable`,
        },
        // The Hyperdrive bindings in cloudflare.config.ts, pointed at the local server (see TEST_HYPERDRIVE above).
        hyperdrives: { HYPERDRIVE: TEST_HYPERDRIVE, HYPERDRIVE_SAFFRON: TEST_HYPERDRIVE_SAFFRON },
        // The tier and settings cache, kept in memory by Miniflare, never the real namespace.
        kvNamespaces: ["CACHE"],
      },
    })),
  ],
  test: {
    // Step 09: the screens' tests run in Node with their own config (vitest.widgets.config.ts), and so
    // does step 10's skills build test, which reads the skill folders from disk.
    exclude: [...configDefaults.exclude, "test/widgets/**", "test/build/**"],
    // Runs once, in Node, before any test file: starts the test Postgres (research R22).
    globalSetup: ["./test/global-setup.ts"],
    // pg is CommonJS. Loaded file by file inside workerd, its require("./client") fails on this
    // computer: the plugin's module fallback looks for the file at a path Windows can't open. So
    // Vite pre-bundles it into one ES module first, as Cloudflare's Vitest docs advise for CommonJS
    // packages. Node's built-in modules stay outside the bundle, for workerd's Node.js support to
    // provide. The Vite plugin bundles pg itself for `cf dev` and deploys, so this is for tests only.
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
