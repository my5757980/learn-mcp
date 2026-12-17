// Step 18: one Worker, three environments (specs/step-18-deploy-and-test/plan.md, decisions 2 to 4).
// Steps 19 and 20 deploy production only (environments.ts), so the modes are development, test and production.
// `cf migrate` converted step 17's wrangler.jsonc into this file; the bindings, triggers and exports
// below are its output, now built from environments.ts for each mode instead of written once.
//
// The mode comes from `--mode`: `cf dev` uses development, Vitest uses test, and the deploy scripts
// pass production (package.json). Each case returns one complete configuration, because
// cloudflare.config.ts doesn't merge environments, and any other mode throws, so a typo can't deploy
// somewhere unexpected. Secrets are declared with bindings.secret() and set outside this file: from
// .dev.vars locally, and with `cf workers secrets update` from the learner's own terminal when
// deployed (scripts/set-secrets.ts). D1's migrations folder moved to `--dir migrations` on
// `cf d1 migrations apply` (the db:auth:* scripts).
//
// Custom domain: the learner has no domain, so production stays on its workers.dev address. With
// one, production's case would add `domains: ["mcp.<your-domain>"]`, and `cf deploy` attaches it
// (RELEASE.md).
import { existsSync } from "node:fs";
import { bindings, defineConfig, exports, triggers } from "cf/config";
import { ENVIRONMENTS, type Environment, LOCAL, type LocalMode } from "./environments.ts";
import { EVENTS_MAX_RETRIES, RELAY_CRON } from "./src/events/queue-names.ts";
import { MAX_RETRIES } from "./src/imports/queue-names.ts";
import { WORKFLOW_CLASS } from "./src/reports/names.ts";
import { queueNames, workflowName } from "./src/shared/resource-names.ts";
// The Worker's entry module, as cf's docs show: cf never loads or runs it here, it only records its
// path, while TypeScript reads its exports, so ctx.exports and the generated Env are typed.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

/** The day this step was created, in UTC (AGENTS.md). */
const COMPATIBILITY_DATE = "2026-12-15";

/**
 * A Hyperdrive binding's local connection string. `cf dev` reads it from .env (`npm run db:connector`,
 * the step-20-dev branch). Vitest sets it itself, to the throwaway test server (vitest.config.ts), and
 * never reads .env, so no test can reach Neon.
 */
function localConnectionString(variable: string, mode: LocalMode): string | undefined {
  if (mode === "development" && existsSync(".env")) process.loadEnvFile(".env");
  return process.env[variable];
}

/** One environment's complete Worker configuration; `local` is the local mode, for the dev connection strings. */
function worker(environment: Environment, local?: LocalMode) {
  const queues = queueNames(environment.workerName);
  // A plain array, outside the `as const` below: the config's triggers must be a mutable list.
  const workerTriggers = [
    // Step 15: the outbox relay, at minute 7 of every hour.
    triggers.scheduled({ schedule: RELAY_CRON }),
    // Step 12: order imports and their dead-letter queue.
    triggers.queue({
      name: queues.orderImports,
      deadLetterQueue: queues.orderImportsDlq,
      maxBatchSize: 5,
      maxBatchTimeout: 5,
      maxConcurrency: 1,
      maxRetries: MAX_RETRIES,
    }),
    triggers.queue({ name: queues.orderImportsDlq, maxBatchSize: 5, maxBatchTimeout: 5, maxConcurrency: 1, maxRetries: 3 }),
    // Step 15: events, one message at a time, and their dead-letter queue.
    triggers.queue({
      name: queues.events,
      deadLetterQueue: queues.eventsDlq,
      maxBatchSize: 1,
      maxBatchTimeout: 0,
      maxConcurrency: 1,
      maxRetries: EVENTS_MAX_RETRIES,
    }),
    triggers.queue({ name: queues.eventsDlq, maxBatchSize: 1, maxBatchTimeout: 0, maxConcurrency: 1, maxRetries: 3 }),
  ];
  return {
    name: environment.workerName,
    compatibilityDate: COMPATIBILITY_DATE,
    entrypoint,
    // Step 17: logs and traces, the same in every environment.
    observability: { enabled: true, traces: { enabled: true } },
    // Step 20: requests are handled next to the databases, not next to the caller (environments.ts).
    ...(environment.region === undefined ? {} : { placement: { region: environment.region } }),
    triggers: workerTriggers,
    env: {
      BETTER_AUTH_URL: bindings.text(environment.betterAuthUrl),
      // Step 18: the queue handler builds its queues' names from it (src/shared/resource-names.ts).
      WORKER_NAME: bindings.text(environment.workerName),
      BETTER_AUTH_SECRET: bindings.secret(),
      CONFIRM_STATE_KEY: bindings.secret(),
      // Step 20: Stripe, in test mode only. Only src/billing/stripe.ts reads them (ARCHITECTURE.md, R7).
      STRIPE_SECRET_KEY: bindings.secret(),
      STRIPE_WEBHOOK_SECRET: bindings.secret(),
      // Step 20: whether the chat may show plans and upgrade links (src/billing/links.ts).
      UPGRADE_LINKS: bindings.text(environment.upgradeLinks),
      DB: bindings.d1({ name: environment.d1.name, id: environment.d1.id }),
      HYPERDRIVE: bindings.hyperdrive({
        id: environment.hyperdrive.shared,
        ...(local ? { dev: { connectionString: localConnectionString("CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE", local) } } : {}),
      }),
      HYPERDRIVE_SAFFRON: bindings.hyperdrive({
        id: environment.hyperdrive.saffron,
        ...(local
          ? { dev: { connectionString: localConnectionString("CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON", local) } }
          : {}),
      }),
      CACHE: bindings.kv({ id: environment.cache.id }),
      ORDER_IMPORTS: bindings.queue({ name: queues.orderImports }),
      EVENTS: bindings.queue({ name: queues.events }),
      USER_STATE: bindings.durableObject({ worker: environment.workerName, exportName: "UserState" }),
      // Step 20: each company's credits used this month (src/billing/usage.ts).
      COMPANY_USAGE: bindings.durableObject({ worker: environment.workerName, exportName: "CompanyUsage" }),
      SALES_REPORT: bindings.workflow({
        name: workflowName(environment.workerName),
        worker: environment.workerName,
        exportName: WORKFLOW_CLASS,
      }),
      AI: bindings.ai({}),
      CALL_LIMIT: bindings.rateLimit({ namespace: environment.callLimitNamespace, simple: { limit: 120, period: 60 } }),
    },
    exports: {
      UserState: exports.durableObject({ storage: "sqlite" }),
      CompanyUsage: exports.durableObject({ storage: "sqlite" }),
      SalesReportWorkflow: exports.workflow({ name: workflowName(environment.workerName) }),
    },
  } as const;
}

export default defineConfig(({ mode }) => {
  switch (mode) {
    case "development":
    case "test":
      return { worker: worker(LOCAL, mode) };
    // API commands, such as `cf d1 list`, evaluate this file without a mode, only for the account;
    // they deploy nothing, so they get the local configuration.
    case undefined:
      return { worker: worker(LOCAL) };
    case "production":
      return { worker: worker(ENVIRONMENTS.production) };
    default:
      throw new Error(`Unknown mode "${mode}": use development, test or production.`);
  }
});
