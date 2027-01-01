// Starts a throwaway local Postgres for the tests, once per run (research R5 and R22).
//
// Vitest runs this file in Node, before any test and outside the Workers runtime. It uses the
// PostgreSQL server programs installed on this computer to keep a test cluster in the OS temp
// folder, with trust login on 127.0.0.1 only, and makes a fresh database for every run. The tests
// reach it from inside workerd over TCP. Nothing here touches Neon, and no password exists anywhere.
//
// The roles mirror Neon's, where nobody is a superuser (research R5):
// - postgres, the cluster's superuser, only sets things up, in this file.
// - stockroom_owner stands in for neondb_owner. It owns the database, runs the migrations and
//   loads the fixtures. Like neondb_owner, it may create databases and roles, and it bypasses
//   row-level security, so no test may treat it as the Worker.
// - matrix_writer may read and change the eight company tables and nothing else, and it doesn't
//   bypass row-level security. The data matrix runs its writes as this role.
// - The Worker's own roles are made by the migrations, as stockroom_owner, on every run.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import pg from "pg";
import { applyMigrations } from "../db/runner.ts";
import { readMigrationFiles } from "../scripts/migration-files.ts";
import { loadFixtureCompany } from "./fixtures/sales.ts";

/** The port of the test server. Set TEST_PG_PORT if 54330 is taken on your computer. */
const PORT = Number(process.env.TEST_PG_PORT ?? "54330");
/** The cluster folder, kept between runs so that initdb (about 25 s) runs only once. */
const CLUSTER = join(tmpdir(), "learn-mcp-step-06-pg");
/** The database every run makes fresh. vitest.config.ts points the tests' bindings at it. */
const DATABASE = "stockroom_test";
const EXE = process.platform === "win32" ? ".exe" : "";

/** The roles made here if missing, with the attributes that mirror Neon's (research R5). */
const ROLES = {
  // Like neondb_owner: makes databases and roles, and bypasses row-level security.
  stockroom_owner: "LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS",
  // The data matrix's writer: no bypass, and no rights beyond the grants at the end of setup().
  matrix_writer: "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE",
} as const;

/**
 * The eight company tables, each named. matrix_writer gets SELECT, INSERT, UPDATE and DELETE on
 * them, but never TRUNCATE: row-level security doesn't cover TRUNCATE, which is tested on its own.
 */
const COMPANY_TABLES = [
  "public.categories",
  "public.products",
  "public.customers",
  "public.orders",
  "public.order_items",
  "staging.flat_sales",
  "staging.sales_1nf",
  "staging.resolved_conflicts",
];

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
 * Runs one PostgreSQL program and waits for it to exit.
 *
 * spawn with no shell, because the Windows path has spaces. Its output is ignored rather than
 * piped: `pg_ctl start` leaves the server running in the background, and a server holding an open
 * pipe would keep this promise waiting. The server writes to its own log file instead.
 */
function runProgram(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${basename(file)} exited with code ${code}`))));
  });
}

export default async function setup(): Promise<() => Promise<void>> {
  const bin = findPgBin();
  const pgCtl = join(bin, `pg_ctl${EXE}`);
  const log = join(CLUSTER, "server.log");

  if (!existsSync(join(CLUSTER, "PG_VERSION"))) {
    await runProgram(join(bin, `initdb${EXE}`), [
      "-D", CLUSTER, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C",
    ]);
  }
  // A server left running by an interrupted run would hold the port, so stop it first.
  await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  // Ubuntu's PostgreSQL puts its socket in /var/run/postgresql, where a usual user can't write, so
  // elsewhere than Windows the socket goes in the cluster folder. The tests connect over TCP either way.
  const socket = process.platform === "win32" ? "" : ` -k ${CLUSTER}`;
  try {
    await runProgram(pgCtl, ["start", "-w", "-D", CLUSTER, "-l", log, "-o", `-p ${PORT} -h 127.0.0.1${socket}`]);
  } catch (error) {
    throw new Error(
      `The test Postgres didn't start on 127.0.0.1:${PORT}. If that port is taken, set TEST_PG_PORT ` +
        `to a free one. The server's log is ${log}.`,
      { cause: error },
    );
  }

  // As postgres, only to set up. The role names are constants of this file, never input.
  const admin = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: "postgres" });
  admin.on("error", () => {}); // a drop fails the next query instead of crashing the run
  await admin.connect();
  try {
    for (const [role, attributes] of Object.entries(ROLES)) {
      const existing = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      // ALTER as well as CREATE, so a role from an older run gets today's attributes too.
      await admin.query(`${existing.rowCount === 0 ? "CREATE" : "ALTER"} ROLE ${role} ${attributes}`);
    }
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    // Scratch databases are dropped by the tests that make them, unless a run was interrupted.
    const leftovers = await admin.query<{ datname: string }>(
      String.raw`SELECT datname FROM pg_database WHERE datname LIKE 'scratch\_%'`,
    );
    for (const { datname } of leftovers.rows) {
      await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
    // The Worker's roles belong to the whole server, so they outlive the databases dropped
    // above, where all their rights were. Dropping them lets the migrations make them again as
    // stockroom_owner, as on a fresh Neon branch: stockroom_owner isn't a superuser, so it could
    // never change a role that postgres made.
    await admin.query("DROP ROLE IF EXISTS stockroom_app, stockroom_reader");
    await admin.query(`CREATE DATABASE ${DATABASE} OWNER stockroom_owner`);
  } finally {
    await admin.end();
  }

  // The same migrations, through the same runner, as `npm run db:migrate` applies to Neon, and as
  // the same kind of owner: one that isn't a superuser.
  const owner = new pg.Client({ host: "127.0.0.1", port: PORT, user: "stockroom_owner", database: DATABASE });
  owner.on("error", () => {});
  await owner.connect();
  try {
    await applyMigrations(owner, readMigrationFiles(), () => {});
    // Two tiny companies whose answers were worked out by hand (test/fixtures/sales.ts).
    await loadFixtureCompany(owner, "fixture-a", "A");
    await loadFixtureCompany(owner, "fixture-b", "B");
    // Migration 0007 makes the connector role without a login. On Neon, npm run db:connector gives
    // it a login and a generated password; here, trust login on 127.0.0.1 needs no password.
    await owner.query("ALTER ROLE stockroom_app LOGIN");
    // The data matrix's writer may read and change the company tables, and nothing else.
    await owner.query("GRANT USAGE ON SCHEMA public, staging TO matrix_writer");
    await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${COMPANY_TABLES.join(", ")} TO matrix_writer`);
  } finally {
    await owner.end();
  }

  return async () => {
    await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  };
}
