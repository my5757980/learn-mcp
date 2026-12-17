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
import { removeDemoCompany } from "../db/seed.ts";
import { setCompany } from "../db/tenant.ts";
import { readMigrationFiles } from "../scripts/migration-files.ts";
import { loadFixtureImport } from "./fixtures/imports.ts";
import { loadFixturePlan } from "./fixtures/plans.ts";
import { loadFixturePlaybook } from "./fixtures/playbooks.ts";
import { loadFixturePolicies } from "./fixtures/policies.ts";
import { loadFixtureReport } from "./fixtures/reports.ts";
import { loadFixtureCompany } from "./fixtures/sales.ts";

// Step 08 (research R1): the tests need pgvector, which a usual Windows install of PostgreSQL lacks.
// A git-ignored .env.test can name the PostgreSQL to use (PG_BIN, and TEST_PG_PORT if needed). It is
// read here, before the settings below, and never overrides a variable that is already set (CI sets
// PG_BIN itself).
const TEST_ENV_FILE = join(import.meta.dirname, "..", ".env.test");
if (existsSync(TEST_ENV_FILE)) process.loadEnvFile(TEST_ENV_FILE);

/** The port of the test server. Set TEST_PG_PORT if 54339 is taken on your computer. */
const PORT = Number(process.env.TEST_PG_PORT ?? "54339");
/** The cluster folder, kept between runs so that initdb (about 25 s) runs only once. */
const CLUSTER = join(tmpdir(), "learn-mcp-step-21-pg");
/** The database every run makes fresh. vitest.config.ts points the tests' bindings at it. */
const DATABASE = "stockroom_test";
/**
 * The dedicated company's own database, also made fresh every run, with the same migrations.
 * vitest.config.ts points HYPERDRIVE_SAFFRON at it, as Neon's tenant_saffron is in production.
 */
const SAFFRON_DATABASE = "stockroom_test_saffron";
const EXE = process.platform === "win32" ? ".exe" : "";

/** The roles made here if missing, with the attributes that mirror Neon's (research R5). */
const ROLES = {
  // Like neondb_owner: makes databases and roles, and bypasses row-level security.
  stockroom_owner: "LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS",
  // The data matrix's writer: no bypass, and no rights beyond the grants at the end of setup().
  matrix_writer: "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE",
} as const;

/**
 * The company tables, each named: step 06's eight, step 07's tenants and company_settings, step
 * 08's policy tables, step 10's playbook tables, step 12's import tables, step 13's report tables and step 15's event
 * tables, step 16's audit log, and step 20's three billing tables. matrix_writer gets SELECT,
 * INSERT, UPDATE and DELETE on them, but never TRUNCATE: row-level security doesn't cover TRUNCATE,
 * which is tested on its own.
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
  "public.tenants",
  "public.company_settings",
  "public.policy_documents",
  "public.policy_passages",
  "public.company_playbooks",
  "public.company_playbook_entries",
  "public.imports",
  "public.import_rows",
  "public.sales_reports",
  "public.sales_report_lines",
  "public.event_sequences",
  "public.event_outbox",
  "public.audit_log",
  "public.company_plans",
  "public.checkout_sessions",
  "public.stripe_events",
];

/**
 * The tier records in the shared test database (migration 0011): the dedicated company, and one
 * explicit shared row for fixture-b, so the data matrix has another company's row to try to read.
 * fixture-a has no row, which also means shared.
 */
const TIER_ROWS: [orgId: string, tier: "shared" | "dedicated", binding: string | null][] = [
  ["saffron-retail", "dedicated", "HYPERDRIVE_SAFFRON"],
  ["fixture-b", "shared", null],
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
  // Ubuntu's PostgreSQL (in CI) puts its socket in /var/run/postgresql, where the CI user can't
  // write, so elsewhere than Windows the socket goes in the cluster folder (found in the end-of-step
  // review, T053). The tests connect over TCP either way.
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
  // Step 08's migrations need the vector extension; stop with a pointer instead of a SQL error.
  const vector = await admin.query("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'");
  if (vector.rowCount === 0) {
    throw new Error(`This PostgreSQL (${bin}) has no pgvector. See quickstart.md, section 1.`);
  }
  // pgvector isn't a trusted extension, so stockroom_owner, who isn't a superuser, can't create it.
  // On Neon the owner can. Here the superuser adds it to template1, so every database made from it,
  // the test databases and the migration tests' scratch ones, has it before migration 0013 runs.
  const template = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: "template1" });
  template.on("error", () => {});
  await template.connect();
  try {
    await template.query("CREATE EXTENSION IF NOT EXISTS vector");
  } finally {
    await template.end();
  }
  try {
    for (const [role, attributes] of Object.entries(ROLES)) {
      const existing = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      // ALTER as well as CREATE, so a role from an older run gets today's attributes too.
      await admin.query(`${existing.rowCount === 0 ? "CREATE" : "ALTER"} ROLE ${role} ${attributes}`);
    }
    await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await admin.query(`DROP DATABASE IF EXISTS ${SAFFRON_DATABASE} WITH (FORCE)`);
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
    await admin.query(`CREATE DATABASE ${SAFFRON_DATABASE} OWNER stockroom_owner`);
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
    // Step 08: their policies and product sentences, embedded with the test embedder
    // (test/fixtures/policies.ts). fixture-b gets Saffron's policies, so a crossing would show.
    await loadFixturePolicies(owner, "fixture-a", "standard", "A");
    await loadFixturePolicies(owner, "fixture-b", "saffron", "B");
    // Step 10: their playbooks (test/fixtures/playbooks.ts), which differ in every part.
    await loadFixturePlaybook(owner, "fixture-a", "A");
    await loadFixturePlaybook(owner, "fixture-b", "B");
    // Step 12: one finished import each (test/fixtures/imports.ts), for the data matrix.
    await loadFixtureImport(owner, "fixture-a");
    await loadFixtureImport(owner, "fixture-b");
    // Step 13: one saved report each (test/fixtures/reports.ts), for the data matrix.
    await loadFixtureReport(owner, "fixture-a");
    await loadFixtureReport(owner, "fixture-b");
    // Step 20: the biggest plan for each company that many test files share (test/fixtures/plans.ts), the
    // dedicated one too: plans live in the shared database for every company.
    for (const orgId of ["fixture-a", "fixture-b", "saffron-retail"]) await loadFixturePlan(owner, orgId);
    // stockroom_owner bypasses the rules, as neondb_owner does on Neon, but each row is added with
    // its own company set anyway, as the seed does, so the same steps work for any owner.
    for (const [orgId, tier, binding] of TIER_ROWS) {
      await owner.query("BEGIN");
      try {
        await setCompany(owner, orgId);
        await owner.query("INSERT INTO public.tenants (org_id, tier, database_binding) VALUES ($1, $2, $3)", [
          orgId,
          tier,
          binding,
        ]);
        await owner.query("COMMIT");
      } catch (error) {
        await owner.query("ROLLBACK");
        throw error;
      }
    }
    // fixture-b's settings: the defaults, written down, so the data matrix and the query check have
    // another company's settings row to try to reach. fixture-a has no row, which means the same.
    await owner.query("BEGIN");
    try {
      await setCompany(owner, "fixture-b");
      await owner.query("INSERT INTO public.company_settings (org_id, updated_by) VALUES ($1, 'test_setup')", ["fixture-b"]);
      await owner.query("COMMIT");
    } catch (error) {
      await owner.query("ROLLBACK");
      throw error;
    }
    // Migration 0007 makes the connector role without a login. On Neon, npm run db:connector gives
    // it a login and a generated password; here, trust login on 127.0.0.1 needs no password.
    await owner.query("ALTER ROLE stockroom_app LOGIN");
    // The data matrix's writer may read and change the company tables, and nothing else.
    await owner.query("GRANT USAGE ON SCHEMA public, staging TO matrix_writer");
    await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${COMPANY_TABLES.join(", ")} TO matrix_writer`);
  } finally {
    await owner.end();
  }

  // The dedicated company's database gets the same migrations through the same runner, as
  // `npm run db:migrate:all` gives Neon's tenant_saffron. The migrations load the demo company here
  // too, so its rows are removed, as the dedicated setup script does (research R24): this database
  // holds only its own company's rows. That company is saffron-retail, loaded with fixture B's rows,
  // so they differ from fixture-a's, the shared company the cross-tenant suite uses. The roles belong
  // to the whole server, so the login given above already applies here.
  const saffronOwner = new pg.Client({
    host: "127.0.0.1",
    port: PORT,
    user: "stockroom_owner",
    database: SAFFRON_DATABASE,
  });
  saffronOwner.on("error", () => {});
  await saffronOwner.connect();
  try {
    await applyMigrations(saffronOwner, readMigrationFiles(), () => {});
    await removeDemoCompany(saffronOwner);
    await loadFixtureCompany(saffronOwner, "saffron-retail", "B");
    await loadFixturePolicies(saffronOwner, "saffron-retail", "saffron", "B");
    await loadFixturePlaybook(saffronOwner, "saffron-retail", "B");
    await saffronOwner.query("GRANT USAGE ON SCHEMA public, staging TO matrix_writer");
    await saffronOwner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${COMPANY_TABLES.join(", ")} TO matrix_writer`,
    );
  } finally {
    await saffronOwner.end();
  }

  return async () => {
    await runProgram(pgCtl, ["stop", "-D", CLUSTER, "-m", "fast"]).catch(() => {});
  };
}
