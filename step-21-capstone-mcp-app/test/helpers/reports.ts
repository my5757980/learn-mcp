// Step 13: what the report tests share (test/reports/, the report tools' tests and
// test/tenancy/cross-tenant.test.ts). A company made by newSharedCompany or newDedicatedCompany has
// fixture A's catalog (P-1 to P-3) and customers (1 to 3), and a few orders in 2026. seedYearOrders
// adds many more in another year, so a run walks several pages. Step 14: a run covers a period of whole
// months, and these helpers take a year (its January to December) or a period.
import { env } from "cloudflare:workers";
import type pg from "pg";
import type { ReportParams } from "../../src/reports/params";
import { type Period, firstDay, yearPeriod } from "../../src/reports/period";
import { saveReport, saveRun } from "../../src/reports/store";
import { mergePages } from "../../src/reports/totals";
import { type TenantScope, withTenant } from "../../src/tenancy/router";
import { resolveTier } from "../../src/tenancy/tier";
import type { PlanId } from "../../src/billing/store";
import type { Role, TenantContext } from "../../src/tenant";
import type { SendApproval } from "../../src/tools/approve-report";
import type { TestPerson } from "./seed";

/**
 * Adds `count` orders dated in `year` (spread over its days, 1 January and 31 December included),
 * numbered from `firstId`, each with one line of P-1, P-2 or P-3 at 100.25, and one order on each
 * side of the year, which no report for `year` may count. Two statements, so it is quick.
 */
export async function seedYearOrders(owner: pg.Client, orgId: string, year: number, count: number, firstId = 1000): Promise<void> {
  await owner.query(
    // created_at NULL, as for the spreadsheet's orders: an order with a time has a creator (migration 0009).
    `INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at)
     SELECT $1, $2::int + g, make_date($3::int, 1, 1) + (g * 7919 % (make_date($3::int + 1, 1, 1) - make_date($3::int, 1, 1))), (g % 3) + 1, NULL::timestamptz
     FROM generate_series(0, $4::int - 1) AS g
     UNION ALL SELECT $1, $2::int + $4::int, make_date($3::int, 12, 31), 1, NULL
     UNION ALL SELECT $1, $2::int + $4::int + 1, make_date($3::int, 1, 1) - 1, 2, NULL
     UNION ALL SELECT $1, $2::int + $4::int + 2, make_date($3::int + 1, 1, 1), 3, NULL`,
    [orgId, firstId, year, count],
  );
  await owner.query(
    `INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
     SELECT $1, $2::int + g, 'P-' || ((g % 3) + 1), (g % 5) + 1, 100.25
     FROM generate_series(0, $3::int + 2) AS g`,
    [orgId, firstId, count],
  );
}

/** A year (January to December of it) or a period of whole months. */
export type YearOrPeriod = number | Period;

/** The period a year or a period names. */
export function periodOf(span: YearOrPeriod): Period {
  return typeof span === "number" ? yearPeriod(span) : span;
}

/** One line of a report, as Postgres sums it straight from the orders. */
export interface ExpectedLine {
  kind: "month" | "product" | "customer";
  key: string;
  orders: number;
  units: number;
  cents: number;
}

/** The period's totals and lines, summed by the owner straight from the orders: the answer a run must give. */
export async function expectedReport(owner: pg.Client, orgId: string, span: YearOrPeriod) {
  const period = periodOf(span);
  const where = "o.org_id = $1 AND o.order_date >= $2::date AND o.order_date < $3::date + interval '1 month'";
  const from = `FROM public.orders o JOIN public.order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id WHERE ${where}`;
  const measures = "count(DISTINCT o.order_id)::int AS orders, sum(i.quantity)::int AS units, sum(i.quantity * i.unit_price * 100)::bigint::text AS cents";
  const totals = await owner.query(`SELECT ${measures} ${from}`, [orgId, firstDay(period.start), firstDay(period.end)]);
  const lines = await owner.query(
    `SELECT 'month' AS kind, to_char(o.order_date, 'YYYY-MM') AS key, ${measures} ${from} GROUP BY 2
     UNION ALL SELECT 'product', i.product_code, ${measures} ${from} GROUP BY 2
     UNION ALL SELECT 'customer', o.customer_id::text, ${measures} ${from} GROUP BY 2
     ORDER BY 1, 2`,
    [orgId, firstDay(period.start), firstDay(period.end)],
  );
  const row = totals.rows[0] as { orders: number; units: number | null; cents: string | null };
  return {
    orders: row.orders,
    units: row.units ?? 0,
    cents: Number(row.cents ?? 0),
    lines: (lines.rows as (Omit<ExpectedLine, "cents"> & { cents: string })[]).map((line) => ({ ...line, cents: Number(line.cents) })),
  };
}

/**
 * A run's row, as the owner sees it. updated_at is left out, so a step that writes the same values again
 * still leaves an equal row; the tests that need it read it themselves.
 */
export async function runRow(owner: pg.Client, orgId: string, runId: string) {
  const { rows } = await owner.query(
    `SELECT state, step, error, orders, units, revenue_cents::text AS revenue_cents, ready_at, approve_by,
            approved_by, approved_at, refusal_reason, published_at, ended_at, created_by,
            to_char(period_start, 'YYYY-MM') AS period_start, to_char(period_end, 'YYYY-MM') AS period_end,
            orders_to_read, pages_total, pages_read, asked_at, answer_by, answer, answered_at, cancelled_by, cancel_reason
       FROM public.sales_reports WHERE org_id = $1 AND run_id = $2`,
    [orgId, runId],
  );
  return rows[0] as
    | {
        state: string;
        step: string;
        error: string | null;
        orders: number | null;
        units: number | null;
        revenue_cents: string | null;
        ready_at: Date | null;
        approve_by: Date | null;
        approved_by: string | null;
        approved_at: Date | null;
        refusal_reason: string | null;
        published_at: Date | null;
        ended_at: Date | null;
        created_by: string;
        period_start: string;
        period_end: string;
        orders_to_read: number | null;
        pages_total: number | null;
        pages_read: number;
        asked_at: Date | null;
        answer_by: Date | null;
        answer: string | null;
        answered_at: Date | null;
        cancelled_by: string | null;
        cancel_reason: string | null;
      }
    | undefined;
}

/** A run's saved lines with non-zero orders, sorted as expectedReport sorts them. */
export async function savedLines(owner: pg.Client, orgId: string, runId: string): Promise<ExpectedLine[]> {
  const { rows } = await owner.query(
    `SELECT kind, line_key AS key, orders, units, revenue_cents::text AS cents FROM public.sales_report_lines
      WHERE org_id = $1 AND run_id = $2 AND orders > 0 ORDER BY 1, 2`,
    [orgId, runId],
  );
  return (rows as (Omit<ExpectedLine, "cents"> & { cents: string })[]).map((line) => ({ ...line, cents: Number(line.cents) }));
}

/** Counts a run's saved lines, zero months included. */
export async function lineCount(owner: pg.Client, orgId: string, runId: string): Promise<number> {
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM public.sales_report_lines WHERE org_id = $1 AND run_id = $2", [
    orgId,
    runId,
  ]);
  return (rows[0] as { n: number }).n;
}

/**
 * Saves a new `building` run for `userId` in `orgId`, as the report tools do, and gives its parts. It
 * began on the free plan unless given, which no plan is smaller than, so the run-time plan check never
 * stops it; and its starter hasn't confirmed anything yet, unless given.
 */
export async function saveTestRun(
  orgId: string,
  userId: string,
  span: YearOrPeriod,
  { planId = "free", confirmed = false }: { planId?: PlanId; confirmed?: boolean } = {},
) {
  const runId = crypto.randomUUID();
  const requestId = `test-${crypto.randomUUID()}`;
  const scope: TenantScope = { orgId, requestId, tier: await resolveTier(env, { orgId, requestId }) };
  // What the Workflow is given. The plan and the confirmation are in the saved run, and nowhere else.
  const run: ReportParams = { runId, period: periodOf(span), envelope: { orgId, userId, requestId } };
  await withTenant(scope, env, "write", (db) => saveRun(db, { ...run, planId, confirmed }));
  return { runId, scope, run };
}

/**
 * Saves a run and its report (zeros for every month), as the Workflow would, so the run is `waiting`.
 * No instance is started. A period of more than 12 months can't be saved without a confirmation.
 */
export async function waitingTestRun(orgId: string, userId: string, span: YearOrPeriod) {
  const saved = await saveTestRun(orgId, userId, span);
  const report = await withTenant(saved.scope, env, "write", (db) => saveReport(db, saved.runId, mergePages(periodOf(span), [])));
  return { ...saved, approveBy: report?.approveBy as string };
}

/** The tenant context of a call by `person` in `orgId`, as the token would give it. */
export async function reportCtx(orgId: string, person: TestPerson, role: Role): Promise<TenantContext> {
  const requestId = crypto.randomUUID();
  return { orgId, userId: person.identity.userId, role, tier: await resolveTier(env, { orgId, requestId }), requestId, clientId: "test-client" };
}

/** approve_report's real send: the event to the run's instance, through the Worker's own binding. */
export const realSend: SendApproval = async (id, event) => (await env.SALES_REPORT.get(id)).sendEvent(event);

/**
 * Puts a saved run in a final state as the owner, with what the table's checks ask for: an approver
 * and the time for published and refused, a reason for refused, an error for failed (a failed run has
 * no saved report, so its totals are cleared).
 */
export async function setRunState(owner: pg.Client, orgId: string, runId: string, state: "published" | "refused" | "expired" | "failed", approverId = "someone_admin") {
  const approved = state === "published" || state === "refused" ? approverId : null;
  await owner.query(
    `UPDATE public.sales_reports
       SET state = $3, step = $3, ended_at = now(),
           approved_by = $4, approved_at = CASE WHEN $4::text IS NULL THEN NULL ELSE now() END,
           published_at = CASE WHEN $3 = 'published' THEN now() END,
           refusal_reason = CASE WHEN $3 = 'refused' THEN 'the approver is no longer an admin' END,
           error = CASE WHEN $3 = 'failed' THEN 'A step of the report failed 4 times in a row. Start a new report.' END,
           orders = CASE WHEN $3 = 'failed' THEN NULL ELSE orders END,
           units = CASE WHEN $3 = 'failed' THEN NULL ELSE units END,
           revenue_cents = CASE WHEN $3 = 'failed' THEN NULL ELSE revenue_cents END,
           ready_at = CASE WHEN $3 = 'failed' THEN NULL ELSE ready_at END,
           approve_by = CASE WHEN $3 = 'failed' THEN NULL ELSE approve_by END
     WHERE org_id = $1 AND run_id = $2`,
    [orgId, runId, state, approved],
  );
}
