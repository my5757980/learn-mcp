// npm run db:migrate (the step-06-dev branch) and npm run db:migrate:live (the step-06 branch).
//
// Applies the numbered files in db/migrations/ to the database in DATABASE_OWNER_URL, through the
// same runner the tests use (db/runner.ts; contracts/db-scripts.md). It prints one line per file
// and a count, and exits 1 naming the file when a migration fails or an applied file has changed.
// Node 26 runs this file directly.
import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { applyMigrations } from "../db/runner.ts";
import { readMigrationFiles } from "./migration-files.ts";
import { connectAsOwner } from "./owner-url.ts";

let client: pg.Client | undefined;
try {
  client = await connectAsOwner();
  const result = await applyMigrations(client, readMigrationFiles(), (line) => console.log(line));
  console.log(`${result.applied.length} applied, ${result.skipped.length} already applied, 0 errors.`);
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
