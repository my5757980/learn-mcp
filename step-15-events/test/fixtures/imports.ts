// Step 12: one finished import for each fixture company (specs/step-12-queues/data-model.md).
//
// test/global-setup.ts loads it for fixture-a and fixture-b. The data matrix needs it: a row record
// can only belong to an import of its own company, and both companies' imports have the same ID, so
// a row record added for either passes the foreign key and only the rules can refuse it. The starter
// is no real person, so no test person ever sees these imports. Companies made by a test get none.
// This file imports types only, so it runs in Node (the global setup) and in workerd (the tests).
import type { FixtureClient } from "./sales.ts";

/** The fixture import's ID, the same in both fixture companies. */
export const FIXTURE_IMPORT_ID = "00000000-0000-4000-8000-0000000000f1";

/** Inserts one fixture company's import: finished, with its one row failed. */
export async function loadFixtureImport(client: FixtureClient, orgId: string): Promise<void> {
  await client.query(
    `INSERT INTO public.imports (org_id, import_id, created_by, request_id, status, rows_total, batches_total, finished_at)
     VALUES ($1, $2, 'fixture_admin', 'fixture-request', 'finished', 1, 1, now())`,
    [orgId, FIXTURE_IMPORT_ID],
  );
  await client.query(
    `INSERT INTO public.import_rows (org_id, import_id, row_number, outcome, reason_code, reason)
     VALUES ($1, $2, 2, 'failed', 'quantity', 'quantity must be a whole number from 1 to 1,000')`,
    [orgId, FIXTURE_IMPORT_ID],
  );
}
