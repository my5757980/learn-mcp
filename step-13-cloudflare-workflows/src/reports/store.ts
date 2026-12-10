// The report runs and their lines in Neon (specs/step-13-cloudflare-workflows/data-model.md;
// research R5, R6, R9).
//
// Neon is the record of every run: the Workflow's saved step results are only its working memory.
// Every function here runs inside one withTenant transaction for the company in the run's envelope,
// so the rules keep each run, line and order inside that company. Every move from one state to the
// next is an UPDATE from the state it leaves, so a step that runs twice changes nothing the second
// time (contracts/sales-report-workflow.md, "Safe to run again because").

import { type TenantDb, sql } from "../sales/db";
import { type RoleReader, refusalReason } from "./authority";
import { APPROVAL_DAYS, PAGE_SIZE } from "./names";
import type { ReportParams } from "./params";
import type { LineKind, PageResult, Report, Sum } from "./totals";

/** A new run, as start_sales_report saves it: the run's params (the envelope, the run ID, the year). */
export type NewRun = ReportParams;

/** Why a run failed, and what to do next, as get_report_status and approve_report show it. */
export const START_FAILED = "The report couldn't be started. Start a new report.";
export const TOO_MANY_ORDERS = "Too many orders for one report: the year has more than 100,000, the most one report reads.";
export const BUILD_FAILED = "A step of the report failed 4 times in a row. Start a new report.";

/** What a run is doing, for get_report_status. */
export const WAITING_STEP = "waiting for an admin's approval";
export const APPROVED_STEP = "approved: checking rights, then publishing";

/** $2 the run, $3 the year, $4 the starter, $5 the request. */
const INSERT_RUN = sql`
  INSERT INTO public.sales_reports (org_id, run_id, report_year, created_by, request_id, state, step)
  VALUES ($1, $2::uuid, $3::int, $4, $5, 'building', 'starting')`;

/** $2 the run, $3 the reason. Only a run still building can fail: a saved report never does. */
const MARK_FAILED = sql`
  UPDATE public.sales_reports SET state = 'failed', step = 'failed', error = $3, ended_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'`;

/** $2 the run, $3 the year. Finds the run only if it is this company's, for that year, and building. */
const MARK_COUNTING = sql`
  UPDATE public.sales_reports SET step = 'counting orders'
  WHERE org_id = $1 AND run_id = $2::uuid AND report_year = $3::int AND state = 'building'
  RETURNING run_id`;

/** $2 the year. */
const COUNT_ORDERS = sql`
  SELECT count(*)::int AS orders FROM public.orders
  WHERE org_id = $1 AND order_date >= make_date($2::int, 1, 1) AND order_date < make_date($2::int + 1, 1, 1)`;

/** $2 the run, $3 the progress text. */
const MARK_PAGE = sql`
  UPDATE public.sales_reports SET step = $3
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'`;

/**
 * $2 the year, $3 the last order number already read, $4 the page size. The next page is the next
 * orders of the year by order number, the table's key, so an order added during the run is read at
 * most once (research R6; OFFSET would shift the pages and could count one twice).
 */
const PAGE_BOUNDS = sql`
  SELECT count(*)::int AS orders, max(page.order_id) AS last_order_id
  FROM (
    SELECT order_id FROM public.orders
    WHERE org_id = $1 AND order_date >= make_date($2::int, 1, 1) AND order_date < make_date($2::int + 1, 1, 1)
      AND order_id > $3::int
    ORDER BY order_id
    LIMIT $4::int
  ) AS page`;

/**
 * $2 the year, $3 and $4 the page's bounds (after $3, up to and including $4). Postgres sums the page
 * by month, by product and by customer in one pass, in whole cents, so the step's result is a few
 * kilobytes and its CPU time small. Every join matches the company too. A label never holds a control
 * character, is at most 200 characters, and falls back to the key if a name is empty.
 */
const PAGE_SUMS = sql`
  SELECT
    CASE WHEN GROUPING(l.month) = 0 THEN 'month' WHEN GROUPING(l.product_code) = 0 THEN 'product' ELSE 'customer' END AS kind,
    COALESCE(l.month, l.product_code, l.customer_id::text) AS key,
    COALESCE(l.month, NULLIF(l.product_name, ''), l.product_code, NULLIF(l.customer_name, ''), l.customer_id::text) AS label,
    count(DISTINCT l.order_id)::int AS orders,
    sum(l.quantity)::int AS units,
    sum(l.quantity * l.unit_price * 100)::bigint::text AS cents
  FROM (
    SELECT o.order_id, to_char(o.order_date, 'YYYY-MM') AS month, i.product_code,
      left(regexp_replace(p.name, '[[:cntrl:]]', ' ', 'g'), 200) AS product_name,
      o.customer_id, left(regexp_replace(c.name, '[[:cntrl:]]', ' ', 'g'), 200) AS customer_name,
      i.quantity, i.unit_price
    FROM public.orders o
    JOIN public.order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
    JOIN public.products p ON p.org_id = i.org_id AND p.product_code = i.product_code
    JOIN public.customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
    WHERE o.org_id = $1 AND o.order_date >= make_date($2::int, 1, 1) AND o.order_date < make_date($2::int + 1, 1, 1)
      AND o.order_id > $3::int AND o.order_id <= $4::int
  ) AS l
  GROUP BY GROUPING SETS ((l.month), (l.product_code, l.product_name), (l.customer_id, l.customer_name))
  ORDER BY 1, 2`;

/** $2 the run. The lock makes a save, a claim and a publication of one run take turns. */
const LOCK_RUN = sql`
  SELECT state, approve_by FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid FOR UPDATE`;

/** $2 the run, then the lines as six arrays. The key saves a line at most once per run. */
const INSERT_LINES = sql`
  INSERT INTO public.sales_report_lines (org_id, run_id, kind, line_key, label, orders, units, revenue_cents)
  SELECT $1, $2::uuid, line.kind, line.line_key, line.label, line.orders, line.units, line.revenue_cents
  FROM unnest($3::text[], $4::text[], $5::text[], $6::int[], $7::int[], $8::bigint[])
    AS line(kind, line_key, label, orders, units, revenue_cents)
  ON CONFLICT DO NOTHING`;

/** $2 the run, $3 orders, $4 units, $5 revenue in cents, $6 the days an admin has to approve it, $7 the step. */
const MARK_WAITING = sql`
  UPDATE public.sales_reports
  SET state = 'waiting', step = $7, orders = $3::int, units = $4::int,
    revenue_cents = $5::bigint, ready_at = now(), approve_by = now() + make_interval(days => $6::int)
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'
  RETURNING approve_by`;

/** Saves a new run as `building`, before its Workflow instance exists, so status can always find it. */
export async function saveRun(db: TenantDb, run: NewRun): Promise<void> {
  await db.query(INSERT_RUN, run.runId, run.year, run.envelope.userId, run.envelope.requestId);
}

/** Marks a run whose Workflow couldn't be started as `failed`. */
export async function markStartFailed(db: TenantDb, runId: string): Promise<void> {
  await db.query(MARK_FAILED, runId, START_FAILED);
}

/**
 * "record failure": marks a run whose steps failed for good as `failed`, with the reason, and gives
 * back its state. A saved report is never touched. Null: the run isn't in this company's records.
 */
export async function recordFailure(db: TenantDb, runId: string, reason: string): Promise<{ state: RunState } | null> {
  await db.query(MARK_FAILED, runId, reason);
  return stateOf(db, runId);
}

/** What "start run" found: nothing, or the year's order count and the pages it needs. */
export type Started = { found: false } | { found: true; orders: number; pages: number };

/** "start run": finds the run (this company's, for this year, building), and counts the year's orders. */
export async function startRun(db: TenantDb, runId: string, year: number): Promise<Started> {
  const found = await db.query(MARK_COUNTING, runId, year);
  if (found.length === 0) return { found: false };
  const [{ orders }] = await db.query<{ orders: number }>(COUNT_ORDERS, year);
  // A year without orders still reads one page, which finds nothing.
  return { found: true, orders, pages: Math.max(1, Math.ceil(orders / PAGE_SIZE)) };
}

/**
 * "read orders page <n>": the next PAGE_SIZE orders of the year after order number `after`, summed,
 * and the progress text ("reading orders, page 3 of 10"). `pages` is "start run"'s count, so the
 * text never says "page 4 of 3" if orders arrived since.
 */
export async function readPage(db: TenantDb, runId: string, year: number, after: number, n: number, pages: number): Promise<PageResult> {
  await db.query(MARK_PAGE, runId, `reading orders, page ${n} of ${Math.max(n, pages)}`);
  const [bounds] = await db.query<{ orders: number; last_order_id: number | null }>(PAGE_BOUNDS, year, after, PAGE_SIZE);
  if (bounds.orders === 0 || bounds.last_order_id === null) return { lastOrderId: after, orders: 0, sums: [] };
  const rows = await db.query<{ kind: LineKind; key: string; label: string; orders: number; units: number; cents: string }>(
    PAGE_SUMS,
    year,
    after,
    bounds.last_order_id,
  );
  const sums: Sum[] = rows.map((row) => ({ kind: row.kind, key: row.key, label: row.label, orders: row.orders, units: row.units, cents: Number(row.cents) }));
  return { lastOrderId: bounds.last_order_id, orders: bounds.orders, sums };
}

/**
 * "save report": under the run's lock, saves the report's lines and totals and moves the run to
 * `waiting`, with its approval window. A run already saved gives the same answer again and changes
 * nothing. Null means the run isn't there to save (another company's, or it failed meanwhile).
 */
export async function saveReport(db: TenantDb, runId: string, report: Report): Promise<{ approveBy: string } | null> {
  const [run] = await db.query<{ state: string; approve_by: Date | null }>(LOCK_RUN, runId);
  if (run === undefined) return null;
  if (run.state !== "building") return run.approve_by === null ? null : { approveBy: run.approve_by.toISOString() };

  const lines = [...report.months, ...report.products, ...report.customers];
  await db.query(
    INSERT_LINES,
    runId,
    lines.map((line) => line.kind),
    lines.map((line) => line.key),
    lines.map((line) => line.label),
    lines.map((line) => line.orders),
    lines.map((line) => line.units),
    lines.map((line) => line.cents),
  );
  const [saved] = await db.query<{ approve_by: Date }>(MARK_WAITING, runId, report.orders, report.units, report.cents, APPROVAL_DAYS, WAITING_STEP);
  return { approveBy: saved.approve_by.toISOString() };
}

/** A run as get_report_status reads it. */
export type RunRecord = {
  run_id: string;
  report_year: number;
  created_by: string;
  state: "building" | "waiting" | "approved" | "published" | "refused" | "expired" | "failed";
  step: string;
  error: string | null;
  orders: number | null;
  units: number | null;
  revenue_cents: string | null;
  created_at: Date;
  approve_by: Date | null;
  approved_at: Date | null;
  refusal_reason: string | null;
  published_at: Date | null;
};

/** $2 the run. */
const RUN_BY_ID = sql`
  SELECT run_id, report_year, created_by, state, step, error, orders, units, revenue_cents::text AS revenue_cents,
    created_at, approve_by, approved_at, refusal_reason, published_at
  FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid`;

/** The company's latest run, by the index on (org_id, created_at DESC). */
const LATEST_RUN = sql`
  SELECT run_id, report_year, created_by, state, step, error, orders, units, revenue_cents::text AS revenue_cents,
    created_at, approve_by, approved_at, refusal_reason, published_at
  FROM public.sales_reports WHERE org_id = $1
  ORDER BY created_at DESC, run_id DESC
  LIMIT 1`;

/**
 * $2 the run. The summary's lines: every month in order, and the top 5 products and customers by
 * revenue, a tie going by key (customer numbers as numbers), as the report sorted them.
 */
const SUMMARY_LINES = sql`
  SELECT kind, line_key AS key, label, orders, units, revenue_cents::text AS cents
  FROM (
    SELECT kind, line_key, label, orders, units, revenue_cents,
      row_number() OVER (
        PARTITION BY kind
        ORDER BY revenue_cents DESC, CASE WHEN kind = 'customer' THEN lpad(line_key, 20, '0') ELSE line_key END
      ) AS place
    FROM public.sales_report_lines WHERE org_id = $1 AND run_id = $2::uuid
  ) AS ranked
  WHERE kind = 'month' OR place <= 5
  ORDER BY kind, CASE WHEN kind = 'month' THEN line_key END, place`;

/** The states in which a run has a saved report. */
const SAVED_STATES = new Set(["waiting", "approved", "published", "refused", "expired"]);

/** A run and, once its report is saved, the lines its summary shows. */
export interface StatusRecord {
  run: RunRecord;
  report: Report | null;
}

/** get_report_status's read: the run (by ID, or the company's latest) and its summary's lines. */
export async function readStatus(db: TenantDb, runId: string | undefined): Promise<StatusRecord | null> {
  const [run] = runId === undefined ? await db.query<RunRecord>(LATEST_RUN) : await db.query<RunRecord>(RUN_BY_ID, runId);
  if (run === undefined) return null;
  if (!SAVED_STATES.has(run.state)) return { run, report: null };
  const rows = await db.query<{ kind: LineKind; key: string; label: string; orders: number; units: number; cents: string }>(
    SUMMARY_LINES,
    run.run_id,
  );
  const lines: Sum[] = rows.map((row) => ({ kind: row.kind, key: row.key, label: row.label, orders: row.orders, units: row.units, cents: Number(row.cents) }));
  return {
    run,
    report: {
      year: run.report_year,
      orders: run.orders ?? 0,
      units: run.units ?? 0,
      cents: Number(run.revenue_cents ?? 0),
      months: lines.filter((line) => line.kind === "month"),
      products: lines.filter((line) => line.kind === "product"),
      customers: lines.filter((line) => line.kind === "customer"),
    },
  };
}

/** A run's state. */
export type RunState = RunRecord["state"];

/** A run's state and why it ended, as approve_report answers when its claim changed nothing. */
export type RunEnd = { state: RunState; error: string | null; refusal_reason: string | null };

/** $2 the run. */
const RUN_END = sql`
  SELECT state, error, refusal_reason FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid`;

/** The run's state now, or null when it isn't in this company's records. */
async function stateOf(db: TenantDb, runId: string): Promise<{ state: RunState } | null> {
  const [run] = await db.query<RunEnd>(RUN_END, runId);
  return run === undefined ? null : { state: run.state };
}

/**
 * $2 the run, $3 the admin, $4 the step. One statement, from `waiting` only: of two admins approving
 * at once, one claims the run and the other finds it approved (research R11).
 */
const CLAIM = sql`
  UPDATE public.sales_reports SET state = 'approved', step = $4, approved_by = $3, approved_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'waiting'
  RETURNING run_id`;

/** $2 the run, $3 the admin whose claim it was, $4 the waiting step. */
const UNDO_CLAIM = sql`
  UPDATE public.sales_reports SET state = 'waiting', step = $4, approved_by = NULL, approved_at = NULL
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run. Held while the roles are read and the run is published or refused. */
const LOCK_FOR_PUBLISH = sql`
  SELECT state, approved_by, created_by, refusal_reason FROM public.sales_reports
  WHERE org_id = $1 AND run_id = $2::uuid FOR UPDATE`;

/** $2 the run, $3 the approver. */
const PUBLISH = sql`
  UPDATE public.sales_reports SET state = 'published', step = 'published', published_at = now(), ended_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run, $3 the approver, $4 the reason. */
const REFUSE = sql`
  UPDATE public.sales_reports SET state = 'refused', step = 'refused', refusal_reason = $4, ended_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run. Nobody approved it in time, or a claim's event never reached the run. */
const EXPIRE = sql`
  UPDATE public.sales_reports SET state = 'expired', step = 'expired', ended_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state IN ('waiting', 'approved')`;

/** What approve_report's claim did: the run is now approved by the caller, or it was left as it is. */
export type Claim = { claimed: true } | { claimed: false; run: RunEnd | null };

/** approve_report's claim: a waiting run becomes approved by the caller; any other run is given back as it is. */
export async function claimApproval(db: TenantDb, runId: string, approverId: string): Promise<Claim> {
  const claimed = await db.query(CLAIM, runId, approverId, APPROVED_STEP);
  if (claimed.length > 0) return { claimed: true };
  const [run] = await db.query<RunEnd>(RUN_END, runId);
  return { claimed: false, run: run ?? null };
}

/** Puts a claimed run back to `waiting` when its event couldn't be sent, so it can be approved again. */
export async function undoClaim(db: TenantDb, runId: string, approverId: string): Promise<void> {
  await db.query(UNDO_CLAIM, runId, approverId, WAITING_STEP);
}

/** What "publish report" did: published, refused with the reason, or nothing, with the run's state as it is. */
export type Published = { state: RunState; reason?: string };

/**
 * "publish report" (research R11): under the run's lock, a run approved by this approver is published,
 * unless a right is gone: `readRole` reads both people's roles from D1 now, right before the write. A
 * final run is given back as it is, and so is a run not approved by this approver (nothing is
 * written). If a role can't be read, the transaction rolls back and the step is tried again. Null: the
 * run isn't in this company's records.
 */
export async function publishReport(db: TenantDb, runId: string, approverId: string, readRole: RoleReader): Promise<Published | null> {
  const [run] = await db.query<{ state: RunState; approved_by: string | null; created_by: string; refusal_reason: string | null }>(
    LOCK_FOR_PUBLISH,
    runId,
  );
  if (run === undefined) return null;
  if (run.state === "refused") return { state: "refused", reason: run.refusal_reason as string };
  if (run.state !== "approved" || run.approved_by !== approverId) return { state: run.state };

  const reason = refusalReason(await readRole(approverId), await readRole(run.created_by));
  if (reason !== null) {
    await db.query(REFUSE, runId, approverId, reason);
    return { state: "refused", reason };
  }
  await db.query(PUBLISH, runId, approverId);
  return { state: "published" };
}

/** "record expiry": a run still waiting, or claimed but never published, ends `expired`. */
export async function expireRun(db: TenantDb, runId: string): Promise<{ state: RunState } | null> {
  await db.query(EXPIRE, runId);
  return stateOf(db, runId);
}
