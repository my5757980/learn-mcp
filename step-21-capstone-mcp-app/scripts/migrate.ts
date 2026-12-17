// npm run db:migrate (the dev branch), db:migrate:staging and db:migrate:production: applies the numbered files in
// db/migrations/ to the database that DATABASE_OWNER_URL names, through the same runner that the tests use
// (db/runner.ts). Node runs this file directly, so it uses only erasable TypeScript.

import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { applyMigrations } from "../db/runner.ts";
import { readMigrationFiles } from "./migration-files.ts";
import { connectAsOwner } from "./owner-url.ts";

let client: pg.Client | undefined;
try {
  const files = readMigrationFiles();
  client = await connectAsOwner();
  const result = await applyMigrations(client, files, (line) => console.log(line));
  console.log(`${result.applied.length} applied, ${result.skipped.length} already applied, 0 errors.`);
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
