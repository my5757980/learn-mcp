// npm run db:tenant:saffron (step-18-dev, the local D1), db:tenant:saffron:staging (step-18-staging,
// staging's D1) and db:tenant:saffron:production (step-18, production's D1). contracts/db-scripts.md;
// TENANCY.md.
//
// Sets up the dedicated company, Saffron Retail Group (made up, ID saffron-retail), in three parts,
// and stops at the first failure:
// 1. D1: the organization saffron-retail, with the given person as its admin. They must have signed
//    up first, with a made-up address. The work goes through `cf d1 query` (step 18; it was Wrangler).
// 2. The shared database: saffron-retail's tenants row, which sends its calls to HYPERDRIVE_SAFFRON.
// 3. tenant_saffron: the demo sales copied into saffron-retail with step 06's seed, then the demo
//    company's own rows deleted, so the database holds only Saffron's rows (research R24, FR-019).
//
// Each part checks first and skips what is already there, so running it again changes nothing. It
// prints counts only, never a connection string. Node 26 runs this file directly.
import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { removeDemoCompany, seedCompany } from "../db/seed.ts";
import { setCompany } from "../db/tenant.ts";
import { ENVIRONMENTS, LOCAL } from "../environments.ts";
import { connectAsOwner } from "./owner-url.ts";
import { CfError, jsonIn, runCf } from "./run-cf.ts";

/** The dedicated company: its fixed ID (also its slug), its made-up name and its binding. */
const COMPANY_ID = "saffron-retail";
const COMPANY_NAME = "Saffron Retail Group";
const BINDING = "HYPERDRIVE_SAFFRON";

/**
 * A strict lowercase email pattern, checked before any SQL is built. It allows no quote, space or
 * semicolon, so the address can sit inside a SQL literal safely. The lookups compare it with
 * lower(email), so the case typed at sign-up doesn't matter.
 */
const EMAIL_PATTERN = /^[a-z0-9._+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;

function usage(problem: string): never {
  console.error(`${problem}\nUsage: npm run db:tenant:saffron -- --admin-email <a made-up address you signed up with>`);
  process.exit(1);
}

const args = process.argv.slice(2);
/** Which environment's sign-in database: the first argument, which the npm scripts pass. */
const mode = args[0];
if (mode !== "development" && mode !== "staging" && mode !== "production") {
  usage("Say which environment: development (npm run dev's local D1), staging or production.");
}
const environment = mode === "development" ? LOCAL : ENVIRONMENTS[mode];
/** This environment's sign-in database, as cf names it: its ID, and --local for the local one. */
const AUTH_DATABASE = environment.d1.name;
const location = mode === "development" ? ["--local"] : [];
const emailAt = args.indexOf("--admin-email");
const email = emailAt >= 0 ? args[emailAt + 1]?.trim().toLowerCase() : undefined;
if (email === undefined || email.length > 254 || !EMAIL_PATTERN.test(email)) {
  usage("--admin-email must be the plain, made-up email address the admin signed up with.");
}

/**
 * Runs one SQL text on D1 through cf (`cf d1 query`, a batch when it has several statements) and
 * returns the rows of its last statement. Every value in the SQL is a constant of this file, a checked
 * email, a new UUID or an ISO date, so nothing in it came unchecked from outside.
 */
async function d1(sql: string): Promise<Record<string, unknown>[]> {
  let output: string;
  try {
    output = await runCf(["d1", "query", environment.d1.id, "--sql", sql, ...location]);
  } catch (error) {
    const detail = error instanceof CfError ? `: ${maskSecrets(error.output).slice(-800)}` : "";
    throw new Error(`cf d1 query failed${detail}`);
  }
  // One result per statement, each with its rows: on its own, or under result.
  const parsed = jsonIn(output) as { results?: Record<string, unknown>[] }[] | { result?: { results?: Record<string, unknown>[] }[] } | undefined;
  const statements = Array.isArray(parsed) ? parsed : parsed?.result;
  if (!Array.isArray(statements)) throw new Error("cf d1 query answered, but its output wasn't the expected JSON.");
  return statements.at(-1)?.results ?? [];
}

/** Part 1: the organization and its admin in D1. Returns what it did. */
async function setUpD1(adminEmail: string): Promise<string> {
  const people = await d1(`SELECT id FROM "user" WHERE lower(email) = '${adminEmail}'`);
  if (people.length !== 1) {
    throw new Error(`No account has the email ${adminEmail} in ${AUTH_DATABASE} (${mode}). Sign up with it first, then run this again.`);
  }
  const now = new Date().toISOString();
  const rows = await d1(`
    INSERT INTO organization (id, name, slug, logo, createdAt, metadata)
      SELECT '${COMPANY_ID}', '${COMPANY_NAME}', '${COMPANY_ID}', NULL, '${now}', NULL
      WHERE NOT EXISTS (SELECT 1 FROM organization WHERE id = '${COMPANY_ID}');
    INSERT INTO member (id, organizationId, userId, role, createdAt)
      SELECT '${crypto.randomUUID()}', '${COMPANY_ID}', u.id, 'admin', '${now}' FROM "user" u
      WHERE lower(u.email) = '${adminEmail}'
        AND NOT EXISTS (SELECT 1 FROM member m WHERE m.organizationId = '${COMPANY_ID}' AND m.userId = u.id);
    SELECT (SELECT count(*) FROM organization WHERE id = '${COMPANY_ID}') AS companies,
           (SELECT role FROM member m JOIN "user" u ON u.id = m.userId
             WHERE m.organizationId = '${COMPANY_ID}' AND lower(u.email) = '${adminEmail}') AS role;`);
  const [state] = rows;
  if (Number(state?.companies) !== 1) throw new Error(`D1 has no organization ${COMPANY_ID} after the insert.`);
  return `D1: ${COMPANY_ID} exists, and the account is its ${String(state?.role)}.`;
}

/** Part 2: the tenants row in the shared database, added if it isn't there. */
async function setUpTierRecord(shared: pg.Client): Promise<string> {
  await shared.query("BEGIN");
  try {
    await setCompany(shared, COMPANY_ID);
    const added = await shared.query(
      `INSERT INTO public.tenants (org_id, tier, database_binding) VALUES ($1, 'dedicated', $2)
       ON CONFLICT (org_id) DO NOTHING`,
      [COMPANY_ID, BINDING],
    );
    const { rows } = await shared.query<{ tier: string; database_binding: string | null }>(
      "SELECT tier, database_binding FROM public.tenants WHERE org_id = $1",
      [COMPANY_ID],
    );
    if (rows[0]?.tier !== "dedicated" || rows[0]?.database_binding !== BINDING) {
      throw new Error(`${COMPANY_ID}'s tenants row isn't dedicated with ${BINDING}. Nothing was changed; fix the row by hand.`);
    }
    await shared.query("COMMIT");
    return `Shared database: the tenants row ${added.rowCount === 1 ? "was added" : "was already there"}.`;
  } catch (error) {
    await shared.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/** Part 3: Saffron's rows in tenant_saffron, then the demo company's rows removed. */
async function setUpDedicatedDatabase(dedicated: pg.Client): Promise<string[]> {
  const lines: string[] = [];
  const seeded = await seedCompany(dedicated, COMPANY_ID);
  if (seeded.copied) {
    lines.push("tenant_saffron: copied into saffron-retail:");
    for (const [table, n] of Object.entries(seeded.counts)) lines.push(`  ${table}: ${n}`);
  } else {
    lines.push(`tenant_saffron: saffron-retail already has ${seeded.existingOrders} orders, so nothing was copied.`);
  }
  const removed = await removeDemoCompany(dedicated);
  const total = Object.values(removed).reduce((sum, n) => sum + n, 0);
  lines.push(total === 0 ? "tenant_saffron: no demo rows were left to remove." : `tenant_saffron: removed ${total} demo rows.`);
  return lines;
}

let shared: pg.Client | undefined;
let dedicated: pg.Client | undefined;
try {
  console.log(await setUpD1(email));
  shared = await connectAsOwner("DATABASE_OWNER_URL");
  console.log(await setUpTierRecord(shared));
  dedicated = await connectAsOwner("SAFFRON_DATABASE_OWNER_URL");
  for (const line of await setUpDedicatedDatabase(dedicated)) console.log(line);
  console.log("Saffron Retail Group is set up. Running this again changes nothing.");
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await shared?.end().catch(() => {});
  await dedicated?.end().catch(() => {});
}
