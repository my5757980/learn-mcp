// Starts a throwaway local Postgres for the tests, once per run.
//
// Vitest runs this file in Node, before any test and outside the Workers runtime. It uses the PostgreSQL programs
// installed on this computer to keep a test cluster in the system's temp folder, with trust login on 127.0.0.1 only,
// and makes a fresh database for every run. The tests reach it from inside workerd over TCP. Nothing here touches
// Neon, and no password exists anywhere.
//
// The roles mirror Neon's, where nobody is a superuser:
// - postgres, the cluster's superuser, only sets things up, in this file.
// - stockroom_owner stands in for neondb_owner. It owns the database and runs the migrations. Like neondb_owner, it
//   may create databases and roles, and it bypasses row-level security, so no test may treat it as the Worker.
// - matrix_writer may read and change every company table, and doesn't bypass row-level security. The tests of the
//   database's own rules write as this role, so only the rules can stop them.
// - stockroom_app, the Worker's own role, is made by the migrations, as stockroom_owner, on every run.

import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import pg from "pg";
import { applyMigrations } from "../db/runner.ts";
import { readMigrationFiles } from "../scripts/migration-files.ts";

// A git-ignored .env.test can name the PostgreSQL to use (PG_BIN, and TEST_PG_PORT if needed). It never overrides a
// variable that is already set: CI sets PG_BIN itself.
const TEST_ENV_FILE = join(import.meta.dirname, "..", ".env.test");
if (existsSync(TEST_ENV_FILE)) process.loadEnvFile(TEST_ENV_FILE);

/** The port of the test server. Set TEST_PG_PORT if 54339 is taken on your computer. */
const PORT = Number(process.env.TEST_PG_PORT ?? "54339");
/** The cluster's folder, kept between runs because making one takes a while. */
const CLUSTER = join(tmpdir(), "learn-mcp-step-21-pg");
/** The database every run makes fresh. vitest.config.ts points the tests' bindings at it. */
const DATABASE = "stockroom_test";
const EXE = process.platform === "win32" ? ".exe" : "";

/** The roles made here, with the attributes that mirror Neon's. */
const ROLES = {
  stockroom_owner: "LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS",
  matrix_writer: "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE",
} as const;

/** Finds the folder with initdb and pg_ctl: PG_BIN, then PATH, then the Windows installer's folder. */
function findPgBin(): string {
  const has = (dir: string) => existsSync(join(dir, `initdb${EXE}`)) && existsSync(join(dir, `pg_ctl${EXE}`));
  if (process.env.PG_BIN && has(process.env.PG_BIN)) return process.env.PG_BIN;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (dir !== "" && has(dir)) return dir;
  }
  const installed = "C:\\Program Files\\PostgreSQL";
  if (process.platform === "win32" && existsSync(installed)) {
    const versions = readdirSync(installed)
      .filter((name) => /^\d+$/.test(name))
      .sort((a, b) => Number(b) - Number(a));
    for (const version of versions) {
      const dir = join(installed, version, "bin");
      if (has(dir)) return dir;
    }
  }
  throw new Error("The tests need a local PostgreSQL server. Install PostgreSQL 16 or later, or set PG_BIN.");
}

/**
 * Runs one PostgreSQL program and waits for it to exit. Its output is ignored rather than piped: `pg_ctl start`
 * leaves the server running in the background, and a server holding an open pipe would keep this promise waiting. The
 * server writes to its own log file instead.
 */
function runProgram(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${basename(file)} exited with code ${code}`))));
  });
}

/** Connects as `user`, runs `work`, and closes the connection whatever happens. */
async function as<T>(user: string, database: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ host: "127.0.0.1", port: PORT, user, database });
  client.on("error", () => {}); // A drop fails the next query instead of crashing the run.
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export default async function setup(): Promise<() => Promise<void>> {
  const bin = findPgBin();
  const pgCtl = join(bin, `pg_ctl${EXE}`);
  const log = join(CLUSTER, "server.log");

  if (!existsSync(join(CLUSTER, "PG_VERSION"))) {
    await runProgram(join(bin, `initdb${EXE}`), ["-D", CLUSTER, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"]);
  }
  // A server left running by an interrupted run would hold the port, so stop it first.
  await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  // Ubuntu's PostgreSQL, in CI, puts its socket where the CI user can't write, so elsewhere than on Windows the socket
  // goes in the cluster's folder. The tests connect over TCP either way.
  const socket = process.platform === "win32" ? "" : ` -k ${CLUSTER}`;
  try {
    await runProgram(pgCtl, ["start", "-w", "-D", CLUSTER, "-l", log, "-o", `-p ${PORT} -h 127.0.0.1${socket}`]);
  } catch (error) {
    throw new Error(
      `The test Postgres didn't start on 127.0.0.1:${PORT}. If that port is taken, set TEST_PG_PORT to a free one. The server's log is ${log}.`,
      { cause: error },
    );
  }

  // The names below are constants of this file, never input.
  await as("postgres", "postgres", async (admin) => {
    for (const [role, attributes] of Object.entries(ROLES)) {
      const existing = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      await admin.query(`${existing.rowCount === 0 ? "CREATE" : "ALTER"} ROLE ${role} ${attributes}`);
    }
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    // Scratch databases are dropped by the tests that make them, unless a run was interrupted.
    const leftovers = await admin.query<{ datname: string }>(String.raw`SELECT datname FROM pg_database WHERE datname LIKE 'scratch\_%'`);
    for (const { datname } of leftovers.rows) await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    // The Worker's role belongs to the whole server, so it outlives the database dropped above. Dropping it lets the
    // migrations make it again, as on a fresh Neon branch.
    await admin.query("DROP ROLE IF EXISTS stockroom_app");
    await admin.query(`CREATE DATABASE ${DATABASE} OWNER stockroom_owner`);
  });

  // The same migrations, through the same runner, as `npm run db:migrate` applies to Neon.
  await as("stockroom_owner", DATABASE, async (owner) => {
    await applyMigrations(owner, readMigrationFiles(), () => {});
    // The migrations make the connector role without a login. On Neon, `npm run db:connector` gives it one with a
    // generated password. Here, trust login on 127.0.0.1 needs none.
    await owner.query("ALTER ROLE stockroom_app LOGIN");
    await owner.query("GRANT USAGE ON SCHEMA public TO matrix_writer");
    await owner.query("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO matrix_writer");
  });

  return async () => {
    await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  };
}
