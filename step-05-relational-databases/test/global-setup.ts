// Starts a throwaway local Postgres for the tests, once per run (research R6, FR-027).
//
// Vitest runs this file in Node, before any test and outside the Workers runtime. It uses the
// PostgreSQL server programs installed on this computer to keep a test cluster in the OS temp
// folder, with trust login on 127.0.0.1 only, and makes a fresh database for every run. The tests
// reach it from inside workerd over TCP: the Worker as the read-only role, and the test helpers as
// the owner. Nothing here touches Neon, and no password exists anywhere.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import pg from "pg";
import { applyMigrations } from "../db/runner.ts";
import { readMigrationFiles } from "../scripts/migration-files.ts";
import { loadFixtureCompany } from "./fixtures/sales.ts";

/** The port of the test server. Set TEST_PG_PORT if 54329 is taken on your computer. */
const PORT = Number(process.env.TEST_PG_PORT ?? "54329");
/** The cluster folder, kept between runs so that initdb (about 25 s) runs only once. */
const CLUSTER = join(tmpdir(), "learn-mcp-step-05-pg");
/** The database every run makes fresh. vitest.config.ts points the tests' bindings at it. */
const DATABASE = "stockroom_test";
const EXE = process.platform === "win32" ? ".exe" : "";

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

  const admin = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: "postgres" });
  admin.on("error", () => {}); // a drop fails the next query instead of crashing the run
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    // Scratch databases are dropped by the tests that make them, unless a run was interrupted.
    const leftovers = await admin.query<{ datname: string }>(
      String.raw`SELECT datname FROM pg_database WHERE datname LIKE 'scratch\_%'`,
    );
    for (const { datname } of leftovers.rows) {
      await admin.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
    await admin.query(`CREATE DATABASE ${DATABASE}`);
  } finally {
    await admin.end();
  }

  // The same migrations, through the same runner, as `npm run db:migrate` applies to Neon.
  const owner = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: DATABASE });
  owner.on("error", () => {});
  await owner.connect();
  try {
    await applyMigrations(owner, readMigrationFiles(), () => {});
    // Two tiny companies whose answers were worked out by hand (test/fixtures/sales.ts).
    await loadFixtureCompany(owner, "fixture-a", "A");
    await loadFixtureCompany(owner, "fixture-b", "B");
    // Migration 0006 makes the read-only role without a login. On Neon, npm run db:reader gives it
    // a login and a generated password; here, trust login on 127.0.0.1 needs no password.
    // Roles belong to the whole server, so this also covers runs after the first.
    await owner.query(
      `DO $$ BEGIN
         IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'stockroom_reader') THEN
           ALTER ROLE stockroom_reader LOGIN;
         END IF;
       END $$`,
    );
  } finally {
    await owner.end();
  }

  return async () => {
    await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  };
}
