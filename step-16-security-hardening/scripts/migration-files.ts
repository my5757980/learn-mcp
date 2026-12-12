// Reads the Neon migrations from db/migrations/, in Node. scripts/migrate.ts, the tests' global
// setup and vitest.config.ts all use it, so they always see the same files in the same order.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** One migration file: its name, such as 0001_staging_flat_sales.sql, and its SQL. */
export type MigrationFile = {
  name: string;
  sql: string;
};

/** The folder, relative to the step folder, where the numbered migrations live. */
export const MIGRATIONS_DIR = "db/migrations";

/**
 * Every .sql file in the folder, sorted by name, which is also the order of their numbers.
 * The runner (db/runner.ts) checks the names; this only reads. A missing folder means no
 * migrations yet.
 */
export function readMigrationFiles(dir: string = MIGRATIONS_DIR): MigrationFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}
