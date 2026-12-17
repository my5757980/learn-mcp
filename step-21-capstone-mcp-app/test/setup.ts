/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Every test file gets its own empty D1 database. This gives it the sign-in schema from migrations/, the same files
// that `npm run db:auth:*` applies, so a test can't pass against a schema the deployed Worker doesn't have.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
