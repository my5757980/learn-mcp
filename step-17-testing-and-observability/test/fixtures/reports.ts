// Step 13: one saved sales report for each fixture company (specs/step-13-cloudflare-workflows/
// data-model.md), for 2026; from step 14 (migration 0018) its period is January to December 2026.
//
// test/global-setup.ts loads it for fixture-a and fixture-b. The data matrix needs it: a line can only
// belong to a run of its own company, and both companies' runs have the same ID, so a line added for
// either passes the foreign key and only the rules can refuse it. The starter is no real person, so
// no test person ever sees these runs. Companies made by a test get none.
// This file imports types only, so it runs in Node (the global setup) and in workerd (the tests).
import type { FixtureClient } from "./sales.ts";

/** The fixture run's ID, the same in both fixture companies. */
export const FIXTURE_RUN_ID = "00000000-0000-4000-8000-0000000000f2";

/** Inserts one fixture company's run: saved and waiting, with one month line. */
export async function loadFixtureReport(client: FixtureClient, orgId: string): Promise<void> {
  await client.query(
    `INSERT INTO public.sales_reports (org_id, run_id, period_start, period_end, created_by, request_id, state, step,
       orders, units, revenue_cents, ready_at, approve_by)
     VALUES ($1, $2, '2026-01-01', '2026-12-01', 'fixture_member', 'fixture-request', 'waiting', 'waiting for an admin''s approval',
       1, 2, 50000, now(), now() + interval '7 days')`,
    [orgId, FIXTURE_RUN_ID],
  );
  await client.query(
    `INSERT INTO public.sales_report_lines (org_id, run_id, kind, line_key, label, orders, units, revenue_cents)
     VALUES ($1, $2, 'month', '2026-05', 'May 2026', 1, 2, 50000)`,
    [orgId, FIXTURE_RUN_ID],
  );
}
