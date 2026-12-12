// The migration runner (FR-005, research R5): applies the numbered files in db/migrations/, in
// order, each one at most once, and records each with its checksum in meta.schema_migrations.
//
// It takes a connected client and the files' text, and never touches the file system, so the same
// code runs in Node (scripts/migrate.ts and the tests' global setup) and in workerd
// (test/migrations.test.ts). Node runs this file directly, which is why it uses only erasable
// TypeScript.
//
// The rules, all checked before anything runs:
// - Names look like 0003_second_normal_form.sql, with numbers that only go up.
// - A file that was applied must not have changed. Editing an applied migration would leave the
//   databases that ran the old version different from the ones that run the new one, so a change
//   is always a new file.
// - A file that was applied must still exist.
// Each new file then runs in its own transaction, together with its record, so a failing file
// leaves no change at all.

/** The part of a pg client the runner uses. */
export interface QueryClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** One migration: its file name and its SQL. */
export type Migration = { name: string; sql: string };

/** What a run did: the files it applied now, and the ones that were already applied. */
export type MigrationResult = { applied: string[]; skipped: string[] };

/** Thrown when a run stops. The message always names the file. */
export class MigrationError extends Error {
  override name = "MigrationError";
}

const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

/** Applies every new migration, in order, and returns what it did. */
export async function applyMigrations(
  client: QueryClient,
  migrations: Migration[],
  log: (line: string) => void,
): Promise<MigrationResult> {
  checkNames(migrations);

  // A session lock, so two runs against the same database can't apply the same file twice.
  await client.query("SELECT pg_advisory_lock(hashtext('learn-mcp migrations'))");
  try {
    await client.query("CREATE SCHEMA IF NOT EXISTS meta");
    await client.query(
      `CREATE TABLE IF NOT EXISTS meta.schema_migrations (
         name text PRIMARY KEY,
         checksum text NOT NULL,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await client.query("SELECT name, checksum FROM meta.schema_migrations");
    const applied = new Map(rows.map((row) => [String(row.name), String(row.checksum)]));

    const checksums = new Map<string, string>();
    for (const migration of migrations) checksums.set(migration.name, await checksum(migration.sql));

    for (const [name, recordedChecksum] of applied) {
      const current = checksums.get(name);
      if (current === undefined) {
        throw new MigrationError(
          `${name} was applied to this database, but its file is missing. Restore the file; never delete an applied migration.`,
        );
      }
      if (current !== recordedChecksum) {
        throw new MigrationError(
          `${name} has changed since it was applied. Nothing was run. Undo the edit, and put the change in a new migration file.`,
        );
      }
    }

    const result: MigrationResult = { applied: [], skipped: [] };
    for (const migration of migrations) {
      if (applied.has(migration.name)) {
        result.skipped.push(migration.name);
        log(`already applied ${migration.name}`);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query("INSERT INTO meta.schema_migrations (name, checksum) VALUES ($1, $2)", [
          migration.name,
          checksums.get(migration.name),
        ]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        const reason = error instanceof Error ? error.message : String(error);
        throw new MigrationError(`${migration.name} failed, and left no change: ${reason}`);
      }
      result.applied.push(migration.name);
      log(`applied ${migration.name}`);
    }
    return result;
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('learn-mcp migrations'))").catch(() => {});
  }
}

/** Refuses badly named files, repeated numbers and numbers out of order, before anything runs. */
function checkNames(migrations: Migration[]): void {
  let previous = 0;
  for (const migration of migrations) {
    const match = NAME.exec(migration.name);
    if (match === null) {
      throw new MigrationError(
        `The migration name ${JSON.stringify(migration.name)} is not in the form 0001_lower_case_words.sql.`,
      );
    }
    const number = Number(match[1]);
    if (number <= previous) {
      throw new MigrationError(
        `The migration ${migration.name} repeats a number or comes out of order. Each file needs the next number.`,
      );
    }
    previous = number;
  }
}

/**
 * The SHA-256 of a file's SQL, in hex. Line endings are made the same first, so a checkout that
 * turned \n into \r\n on Windows doesn't look like an edit.
 */
async function checksum(sql: string): Promise<string> {
  const bytes = new TextEncoder().encode(sql.replace(/\r\n/g, "\n"));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** One tenant database for applyMigrationsToEvery: a name for the messages, and a connected client. */
export type TenantDatabase = { name: string; client: QueryClient };

/** What a run did in one database. */
export type DatabaseResult = { name: string } & MigrationResult;

/**
 * Applies the same migrations to every tenant database, in the order given (step 07, FR-018;
 * contracts/db-scripts.md): the shared database first, then each dedicated one. It stops at the
 * first failure, with an error that names the database and the migration. Each migration runs in
 * its own transaction, so nothing is half applied, and the next run carries on where this one
 * stopped. The log lines start with the database's name.
 */
export async function applyMigrationsToEvery(
  databases: TenantDatabase[],
  migrations: Migration[],
  log: (line: string) => void,
): Promise<DatabaseResult[]> {
  const results: DatabaseResult[] = [];
  for (const { name, client } of databases) {
    try {
      const result = await applyMigrations(client, migrations, (line) => log(`${name}: ${line}`));
      results.push({ name, ...result });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`${name}: ${reason} The databases before it are migrated; run the command again once it is fixed.`);
    }
  }
  return results;
}
