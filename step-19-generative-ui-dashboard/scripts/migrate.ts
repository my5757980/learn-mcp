// npm run db:migrate (:staging, :production): the shared database only, as in step 06.
// npm run db:migrate:all (:staging, :production): every tenant database (step 07, FR-018).
//
// Applies the numbered files in db/migrations/ through the same runner the tests use (db/runner.ts;
// contracts/db-scripts.md). Without --all it migrates DATABASE_OWNER_URL, printing one line per file
// and a count. With --all it migrates every database in TENANT_TARGETS (db/connector.ts), the shared
// one first, prints one line per database, and stops at the first failure, naming the database and
// the migration. It exits 1 on any failure, or when the databases don't end with the same list.
// Node 26 runs this file directly.
import type pg from "pg";
import { TENANT_TARGETS } from "../db/connector.ts";
import { maskSecrets } from "../db/mask.ts";
import { applyMigrations, applyMigrationsToEvery } from "../db/runner.ts";
import { readMigrationFiles } from "./migration-files.ts";
import { connectAsOwner, ownerUrl } from "./owner-url.ts";

const every = process.argv.includes("--all");
const clients: pg.Client[] = [];
try {
  const files = readMigrationFiles();
  if (!every) {
    const client = await connectAsOwner("DATABASE_OWNER_URL");
    clients.push(client);
    const result = await applyMigrations(client, files, (line) => console.log(line));
    console.log(`${result.applied.length} applied, ${result.skipped.length} already applied, 0 errors.`);
  } else {
    // Every database connects before anything runs, so an unreachable one stops the run before any
    // change. Each is named by its database and its binding, never by its connection string.
    const databases = [];
    for (const target of TENANT_TARGETS) {
      const client = await connectAsOwner(target.ownerVariable);
      clients.push(client);
      const database = decodeURIComponent(new URL(ownerUrl(target.ownerVariable)).pathname.slice(1));
      databases.push({ name: `${database} (${target.binding})`, client });
    }
    const results = await applyMigrationsToEvery(databases, files, () => {});
    for (const { name, applied, skipped } of results) {
      console.log(`${name}: ${applied.length} applied${applied.length > 0 ? ` (${applied.join(", ")})` : ""}, ${skipped.length} already applied.`);
    }
    const lists = results.map(({ applied, skipped }) => [...skipped, ...applied].sort().join(","));
    if (new Set(lists).size !== 1) {
      console.error("The databases don't have the same migrations. Run the command again, and check the names above.");
      process.exitCode = 1;
    } else {
      console.log(`Every tenant database has the same ${files.length} migrations.`);
    }
  }
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  for (const client of clients) await client.end().catch(() => {});
}
