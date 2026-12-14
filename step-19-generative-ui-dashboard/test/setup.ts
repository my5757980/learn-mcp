/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { ResolveError } from "../src/events/webhook/resolve";
import { transport } from "../src/events/webhook/transport";

// Every test file gets its own empty D1 database. This gives it the sign-in schema from
// migrations/, the same files `cf d1 migrations apply --dir migrations` uses, so a test can't pass against a
// schema the deployed Worker doesn't have. Applying is idempotent.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// Step 15: no test reaches the network (specs/step-15-events/tasks.md T020). The events code sends
// every webhook request, and every lookup of a webhook's host, through one transport object. Here it
// refuses both, so a test that forgets the fake (test/helpers/webhook-fake.ts) fails closed instead
// of calling a real address. The fake's restore() puts these refusals back.
transport.fetch = async () => {
  throw new TypeError("No network in the tests: install the webhook fake (test/helpers/webhook-fake.ts).");
};
transport.resolve = async () => {
  throw new ResolveError("resolver_error");
};
