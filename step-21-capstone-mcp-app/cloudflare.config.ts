// One Worker, four modes: development and test on this computer, staging and production on Cloudflare.
//
// The mode comes from `--mode`: `cf dev` uses development, Vitest uses test, and the deploy scripts pass
// staging or production (package.json). Each case returns one complete configuration, because
// cloudflare.config.ts doesn't merge environments, and any other mode throws, so a typo can't deploy
// somewhere unexpected. What differs between the modes is in environments.ts.
//
// Secrets are declared with bindings.secret() and set outside this file: from .dev.vars locally, and with
// `cf workers secrets update` from the learner's own terminal when deployed (scripts/set-secrets.ts). D1's
// migrations are in migrations/ (`npm run db:auth:*`), and Neon's are in db/migrations/ (`npm run db:migrate*`).
import { existsSync } from "node:fs";
import { bindings, defineConfig, triggers } from "cf/config";
import { ENVIRONMENTS, type Environment, LOCAL, type LocalMode } from "./environments.ts";
import { MAX_RETRIES } from "./src/imports/retry.ts";
import { MAX_CALLS_PER_MINUTE, MAX_CHANGES_PER_MINUTE } from "./src/shared/call-limits.ts";
import { queueNames } from "./src/shared/resource-names.ts";
// The Worker's entry module, as cf's docs show: cf never loads or runs it here, it only records its path, while
// TypeScript reads its exports, so the generated Env is typed.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

/** The day this step was created, in UTC (AGENTS.md). */
const COMPATIBILITY_DATE = "2026-12-17";

/** Where .env keeps the connection string that `npm run dev` gives the HYPERDRIVE binding. */
const LOCAL_CONNECTION = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

/**
 * The Hyperdrive binding's local connection string. `cf dev` reads it from .env (`npm run db:connector`, the
 * dev branch). Vitest sets it itself, to the throwaway test server (vitest.config.ts), and never reads .env,
 * so no test can reach Neon.
 */
function localConnectionString(mode: LocalMode): string | undefined {
  if (mode === "development" && existsSync(".env")) process.loadEnvFile(".env");
  return process.env[LOCAL_CONNECTION];
}

/** One environment's complete Worker configuration; `local` is the local mode, for the dev connection string. */
function worker(environment: Environment, local?: LocalMode) {
  const queues = queueNames(environment.workerName);
  // Outside the `as const` below, because the triggers must be a plain list. A piece of an import is a run of its own,
  // so a slow one never uses up another one's time. They run one by one: pieces of the same import would only wait for
  // each other, and that wait counts against the database's five seconds.
  const workerTriggers = [
    triggers.queue({
      name: queues.imports,
      deadLetterQueue: queues.importsDlq,
      maxBatchSize: 1,
      maxBatchTimeout: 0,
      maxConcurrency: 1,
      maxRetries: MAX_RETRIES,
    }),
    triggers.queue({ name: queues.importsDlq, maxBatchSize: 1, maxBatchTimeout: 0, maxConcurrency: 1, maxRetries: MAX_RETRIES }),
  ];
  return {
    name: environment.workerName,
    compatibilityDate: COMPATIBILITY_DATE,
    entrypoint,
    observability: { enabled: true, traces: { enabled: true } },
    // Requests are handled next to the databases, not next to the caller (environments.ts).
    ...(environment.region === undefined ? {} : { placement: { region: environment.region } }),
    triggers: workerTriggers,
    env: {
      // The queue handler tells its two queues apart by it (src/shared/resource-names.ts).
      WORKER_NAME: bindings.text(environment.workerName),
      BETTER_AUTH_URL: bindings.text(environment.betterAuthUrl),
      BETTER_AUTH_SECRET: bindings.secret(),
      CONFIRM_STATE_KEY: bindings.secret(),
      DB: bindings.d1({ name: environment.d1.name, id: environment.d1.id }),
      HYPERDRIVE: bindings.hyperdrive({
        id: environment.hyperdrive,
        ...(local ? { dev: { connectionString: localConnectionString(local) } } : {}),
      }),
      IMPORTS: bindings.queue({ name: queues.imports }),
      // Counted per person in their company (src/security/limits.ts).
      CALL_LIMIT: bindings.rateLimit({ namespace: environment.limits.calls, simple: { limit: MAX_CALLS_PER_MINUTE, period: 60 } }),
      CHANGE_LIMIT: bindings.rateLimit({ namespace: environment.limits.changes, simple: { limit: MAX_CHANGES_PER_MINUTE, period: 60 } }),
    },
  } as const;
}

export default defineConfig(({ mode }) => {
  switch (mode) {
    case "development":
    case "test":
      return { worker: worker(LOCAL, mode) };
    // API commands, such as `cf d1 list`, evaluate this file without a mode, only for the account; they deploy
    // nothing, so they get the local configuration.
    case undefined:
      return { worker: worker(LOCAL) };
    case "staging":
    case "production":
      return { worker: worker(ENVIRONMENTS[mode]) };
    default:
      throw new Error(`Unknown mode "${mode}": use development, test, staging or production.`);
  }
});
