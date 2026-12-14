// npm run db:auth:local, db:auth:staging and db:auth:production (step 18): applies the sign-in schema
// in migrations/ to one environment's D1 database with `cf d1 migrations apply`, which takes the
// database's ID, not its name, and writes to the remote database unless --local is given
// (AGENTS.md, Working in a step). The ID comes from environments.ts, so a mode can only ever reach
// its own database. The tests apply the same files inside workerd (test/setup.ts), so a test can't
// pass against a schema a deployed Worker doesn't have.
import { ENVIRONMENTS, LOCAL, NOT_CREATED } from "../environments.ts";
import { CfError, runCf } from "./run-cf.ts";

const mode = process.argv[2];
if (mode !== "development" && mode !== "staging" && mode !== "production") {
  console.error("Say which environment: development (npm run dev's local D1), staging or production.");
  process.exit(1);
}

const environment = mode === "development" ? LOCAL : ENVIRONMENTS[mode];
if (environment.d1.id === NOT_CREATED) {
  console.error(`${environment.d1.name} hasn't been created yet: create it, then put its ID into environments.ts.`);
  process.exit(1);
}

console.log(`Applying migrations/ to ${environment.d1.name} (${mode === "development" ? "local" : "remote"}).`);
try {
  // Shown as it runs: the output holds migration names and counts, never a secret.
  await runCf(["d1", "migrations", "apply", environment.d1.id, "--dir", "migrations", ...(mode === "development" ? ["--local"] : [])], {
    show: true,
  });
} catch (error) {
  console.error(error instanceof CfError ? error.message : error);
  process.exit(1);
}
