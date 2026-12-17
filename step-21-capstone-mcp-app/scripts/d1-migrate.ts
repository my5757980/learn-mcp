// npm run db:auth:local, db:auth:staging and db:auth:production: applies the sign-in schema in migrations/ to one
// environment's D1 database. `cf d1 migrations apply` takes the database's ID, not its name, and writes to the remote
// database unless it gets --local. The ID comes from environments.ts, so a mode can only reach its own database. The
// tests apply the same files (test/setup.ts), so they can't pass against a schema that no deployed Worker has.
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
