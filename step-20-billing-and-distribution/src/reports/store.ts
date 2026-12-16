// The report runs and their lines in Neon (specs/step-13-cloudflare-workflows/data-model.md;
// research R5, R6, R9; step 14: the period, the progress and the task's columns, and the question for
// a period over 12 months, and cancelling, specs/step-14-tasks/data-model.md).
//
// Neon is the record of every run: the Workflow's saved step results are only its working memory.
// Every function here runs inside one withTenant transaction for the company in the run's envelope,
// so the rules keep each run, line and order inside that company. Every move from one state to the
// next is an UPDATE from the state it leaves, so a step that runs twice changes nothing the second
// time (contracts/sales-report-workflow.md, "Safe to run again because"), and every write sets
// updated_at, the task's lastUpdatedAt.

import { type PlanReader, SMALLER_PLAN, planShrank } from "../billing/run-time-plan";
import type { PlanId } from "../billing/store";
import { type TenantDb, sql } from "../sales/db";
import { type RoleReader, STARTER_NOT_MEMBER, refusalReason } from "./authority";
import { ANSWER_HOURS, APPROVAL_DAYS, PAGE_SIZE } from "./names";
import type { ReportParams } from "./params";
import { type Period, firstDay, isLong } from "./period";
import type { LineKind, PageResult, Report, Sum } from "./totals";

/** A new run, as start_sales_report and generate_sales_report save it: the run's params (the envelope, the run ID, the period). */
export type NewRun = ReportParams & {
  /** Step 20: the plan the company was on. The run stops if the company moves to a smaller one. */
  planId: PlanId;
  /** Step 20: the starter already confirmed the period and its cost, so the job doesn't ask them again. */
  confirmed: boolean;
};

/** Why a run failed, and what to do next, as get_report_status and approve_report show it. */
export const START_FAILED = "The report couldn't be started. Start a new report.";
export const TOO_MANY_ORDERS = "Too many orders for one report: the period has more than 100,000, the most one report reads.";
export const BUILD_FAILED = "A step of the report failed 4 times in a row. Start a new report.";

/** What a run is doing, for get_report_status. */
export const WAITING_STEP = "waiting for an admin's approval";
export const APPROVED_STEP = "approved: checking rights, then publishing";

/**
 * $2 the run, $3 and $4 the period's first and last months (their first days), $5 the starter, $6 the
 * request, $7 the plan, $8 whether a period over 12 months was confirmed before the run began, $9 the
 * hours an answer may take. Such a run is saved with its question already answered.
 */
const INSERT_RUN = sql`
  INSERT INTO public.sales_reports
    (org_id, run_id, period_start, period_end, created_by, request_id, plan_id, state, step, asked_at, answer_by, answer, answered_at)
  VALUES ($1, $2::uuid, $3::date, $4::date, $5, $6, $7, 'building', 'starting',
    CASE WHEN $8::boolean THEN now() END, CASE WHEN $8::boolean THEN now() + make_interval(hours => $9::int) END,
    CASE WHEN $8::boolean THEN 'confirmed' END, CASE WHEN $8::boolean THEN now() END)
  RETURNING created_at, updated_at`;

/**
 * $2 the run, $3 the reason. Only a run still building, or waiting for its starter's answer, can fail: a
 * saved report never does, and a cancelled run stays cancelled.
 */
const MARK_FAILED = sql`
  UPDATE public.sales_reports SET state = 'failed', step = 'failed', error = $3, ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state IN ('building', 'awaiting_confirmation')`;

/** $2 the run, $3 and $4 the period. Finds the run only if it is this company's, for that period, and building. */
const MARK_COUNTING = sql`
  UPDATE public.sales_reports SET step = 'counting orders', updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND period_start = $3::date AND period_end = $4::date AND state = 'building'
  RETURNING run_id`;

/** $2 and $3 the period: from the first day of its first month to the end of its last month. */
const COUNT_ORDERS = sql`
  SELECT count(*)::int AS orders FROM public.orders
  WHERE org_id = $1 AND order_date >= $2::date AND order_date < $3::date + interval '1 month'`;

/** $2 the run, $3 the period's orders, $4 the pages they need. The question states the orders. */
const SAVE_COUNT = sql`
  UPDATE public.sales_reports SET orders_to_read = $3::int, pages_total = $4::int, updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'`;

/** $2 the run, $3 the progress text, $4 the pages read once this one is. No row: the run ended meanwhile. */
const MARK_PAGE = sql`
  UPDATE public.sales_reports SET step = $3, pages_read = $4::int, updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'
  RETURNING run_id`;

/**
 * $2 and $3 the period, $4 the last order number already read, $5 the page size. The next page is the
 * next orders of the period by order number, the table's key, so an order added during the run is
 * read at most once (research R6; OFFSET would shift the pages and could count one twice).
 */
const PAGE_BOUNDS = sql`
  SELECT count(*)::int AS orders, max(page.order_id) AS last_order_id
  FROM (
    SELECT order_id FROM public.orders
    WHERE org_id = $1 AND order_date >= $2::date AND order_date < $3::date + interval '1 month'
      AND order_id > $4::int
    ORDER BY order_id
    LIMIT $5::int
  ) AS page`;

/**
 * $2 and $3 the period, $4 and $5 the page's bounds (after $4, up to and including $5). Postgres sums the page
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
    WHERE o.org_id = $1 AND o.order_date >= $2::date AND o.order_date < $3::date + interval '1 month'
      AND o.order_id > $4::int AND o.order_id <= $5::int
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
    revenue_cents = $5::bigint, ready_at = now(), approve_by = now() + make_interval(days => $6::int), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'
  RETURNING approve_by`;

/** $2 the run. The plan it began on, while it is still building, locked so a cancel waits its turn. */
const LOCK_BUILDING = sql`
  SELECT plan_id FROM public.sales_reports
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building' FOR UPDATE`;

/** $2 the run, $3 the reason. The job ended it, so nobody is named as having cancelled it. */
const STOP_BUILDING = sql`
  UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = $3, ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building'`;

/**
 * Step 20: the run-time check of the plan, before a step reads any order. A company that moved to a
 * smaller plan since the run began gets no more of it: the run ends here, cancelled, with the reason.
 * Null: the run may go on (or isn't building, which the step finds out itself). If the plan can't be
 * read, the transaction rolls back and the step is tried again.
 */
async function stopOnSmallerPlan(db: TenantDb, runId: string, readPlan: PlanReader): Promise<Stopped | null> {
  const [run] = await db.query<{ plan_id: PlanId }>(LOCK_BUILDING, runId);
  if (run === undefined || !(await planShrank(run.plan_id, readPlan))) return null;
  await db.query(STOP_BUILDING, runId, SMALLER_PLAN);
  return { stopped: "cancelled" };
}

/** Saves a new run as `building`, before its Workflow instance exists, so status can always find it. */
export async function saveRun(db: TenantDb, run: NewRun): Promise<{ createdAt: Date; updatedAt: Date }> {
  const [saved] = await db.query<{ created_at: Date; updated_at: Date }>(
    INSERT_RUN,
    run.runId,
    firstDay(run.period.start),
    firstDay(run.period.end),
    run.envelope.userId,
    run.envelope.requestId,
    run.planId,
    // Only a period over 12 months has a question to answer (migration 0018).
    run.confirmed && isLong(run.period),
    ANSWER_HOURS,
  );
  // Step 14: the task handle gives the saved run's own times.
  return { createdAt: saved.created_at, updatedAt: saved.updated_at };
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

/**
 * Step 14: what a step that writes finds when the run is no longer building, because it was cancelled
 * meanwhile and its instance wasn't terminated (contracts/report-task-workflow.md, "A run that is
 * cancelled meanwhile"): it writes nothing, and the job ends with the run's state. Step 20: or because
 * the company moved to a smaller plan, and this step cancelled it.
 */
export type Stopped = { stopped: RunState };

/** What "start run" found: nothing, the period's order count and the pages it needs, or a run that ended. */
export type Started = { found: false } | { found: true; orders: number; pages: number } | Stopped;

/**
 * "start run": finds the run (this company's, for this period, building), checks the company's plan,
 * counts the period's orders, and saves the count and the pages it needs, for the question and the
 * progress.
 */
export async function startRun(db: TenantDb, runId: string, period: Period, readPlan: PlanReader): Promise<Started> {
  const stopped = await stopOnSmallerPlan(db, runId, readPlan);
  if (stopped !== null) return stopped;
  const found = await db.query(MARK_COUNTING, runId, firstDay(period.start), firstDay(period.end));
  if (found.length === 0) {
    const now = await stateOf(db, runId);
    return now === null || now.state === "building" ? { found: false } : { stopped: now.state };
  }
  const [{ orders }] = await db.query<{ orders: number }>(COUNT_ORDERS, firstDay(period.start), firstDay(period.end));
  // A period without orders still reads one page, which finds nothing.
  const pages = Math.max(1, Math.ceil(orders / PAGE_SIZE));
  await db.query(SAVE_COUNT, runId, orders, pages);
  return { found: true, orders, pages };
}

/**
 * "read orders page <n>": the next PAGE_SIZE orders of the period after order number `after`, summed,
 * with the progress text ("reading orders, page 3 of 10") and the pages read. `pages` is "start
 * run"'s count, so the text never says "page 4 of 3" if orders arrived since. A run no longer
 * building (step 14: cancelled meanwhile) is read no further, and neither is one whose company moved to
 * a smaller plan (step 20).
 */
export async function readPage(
  db: TenantDb,
  runId: string,
  period: Period,
  after: number,
  n: number,
  pages: number,
  readPlan: PlanReader,
): Promise<PageResult | Stopped> {
  const stopped = await stopOnSmallerPlan(db, runId, readPlan);
  if (stopped !== null) return stopped;
  const start = firstDay(period.start);
  const end = firstDay(period.end);
  const marked = await db.query(MARK_PAGE, runId, `reading orders, page ${n} of ${Math.max(n, pages)}`, n);
  if (marked.length === 0) {
    const now = await stateOf(db, runId);
    if (now !== null) return { stopped: now.state };
  }
  const [bounds] = await db.query<{ orders: number; last_order_id: number | null }>(PAGE_BOUNDS, start, end, after, PAGE_SIZE);
  if (bounds.orders === 0 || bounds.last_order_id === null) return { lastOrderId: after, orders: 0, sums: [] };
  const rows = await db.query<{ kind: LineKind; key: string; label: string; orders: number; units: number; cents: string }>(
    PAGE_SUMS,
    start,
    end,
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
  /** The period's first and last months, as YYYY-MM. */
  period_start: string;
  period_end: string;
  created_by: string;
  state: "building" | "awaiting_confirmation" | "waiting" | "approved" | "published" | "refused" | "expired" | "failed" | "cancelled";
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
  ended_at: Date | null;
  orders_to_read: number | null;
  pages_total: number | null;
  pages_read: number;
  asked_at: Date | null;
  answer_by: Date | null;
  answer: "confirmed" | "declined" | null;
  answered_at: Date | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  updated_at: Date;
};


/** $2 the run. */
const RUN_BY_ID = sql`
  SELECT run_id, to_char(period_start, 'YYYY-MM') AS period_start, to_char(period_end, 'YYYY-MM') AS period_end,
    created_by, state, step, error, orders, units, revenue_cents::text AS revenue_cents, created_at, approve_by, approved_at,
    refusal_reason, published_at, ended_at, orders_to_read, pages_total, pages_read, asked_at, answer_by, answer, answered_at,
    cancelled_by, cancel_reason, updated_at
  FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid`;

/** The company's latest run, by the index on (org_id, created_at DESC). */
const LATEST_RUN = sql`
  SELECT run_id, to_char(period_start, 'YYYY-MM') AS period_start, to_char(period_end, 'YYYY-MM') AS period_end,
    created_by, state, step, error, orders, units, revenue_cents::text AS revenue_cents, created_at, approve_by, approved_at,
    refusal_reason, published_at, ended_at, orders_to_read, pages_total, pages_read, asked_at, answer_by, answer, answered_at,
    cancelled_by, cancel_reason, updated_at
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
      period: { start: run.period_start, end: run.period_end },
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
export type RunEnd = { state: RunState; error: string | null; refusal_reason: string | null; cancel_reason: string | null };

/** $2 the run. */
const RUN_END = sql`
  SELECT state, error, refusal_reason, cancel_reason FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid`;

/** The run's state now, or null when it isn't in this company's records. Step 14: the Workflow's save step reads it too. */
export async function runState(db: TenantDb, runId: string): Promise<RunState | null> {
  return (await stateOf(db, runId))?.state ?? null;
}

/** The same, as an object. */
async function stateOf(db: TenantDb, runId: string): Promise<{ state: RunState } | null> {
  const [run] = await db.query<RunEnd>(RUN_END, runId);
  return run === undefined ? null : { state: run.state };
}

/**
 * $2 the run, $3 the admin, $4 the step. One statement, from `waiting` only: of two admins approving
 * at once, one claims the run and the other finds it approved (research R11).
 */
const CLAIM = sql`
  UPDATE public.sales_reports SET state = 'approved', step = $4, approved_by = $3, approved_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'waiting'
  RETURNING run_id`;

/** $2 the run, $3 the admin whose claim it was, $4 the waiting step. */
const UNDO_CLAIM = sql`
  UPDATE public.sales_reports SET state = 'waiting', step = $4, approved_by = NULL, approved_at = NULL, updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run. Held while the roles and the plan are read and the run is published or refused. */
const LOCK_FOR_PUBLISH = sql`
  SELECT state, approved_by, created_by, refusal_reason, plan_id FROM public.sales_reports
  WHERE org_id = $1 AND run_id = $2::uuid FOR UPDATE`;

/** $2 the run, $3 the approver. */
const PUBLISH = sql`
  UPDATE public.sales_reports SET state = 'published', step = 'published', published_at = now(), ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run, $3 the approver, $4 the reason. */
const REFUSE = sql`
  UPDATE public.sales_reports SET state = 'refused', step = 'refused', refusal_reason = $4, ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'approved' AND approved_by = $3`;

/** $2 the run. Nobody approved it in time, or a claim's event never reached the run. */
const EXPIRE = sql`
  UPDATE public.sales_reports SET state = 'expired', step = 'expired', ended_at = now(), updated_at = now()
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
 * unless a right is gone: `readRole` reads both people's roles from D1 now, right before the write, and
 * `readPlan` the company's plan (step 20: it must not be smaller than the one the run began on). A
 * final run is given back as it is, and so is a run not approved by this approver (nothing is
 * written). If a role or the plan can't be read, the transaction rolls back and the step is tried again.
 * Null: the run isn't in this company's records.
 */
export async function publishReport(
  db: TenantDb,
  runId: string,
  approverId: string,
  readRole: RoleReader,
  readPlan: PlanReader,
): Promise<Published | null> {
  const [run] = await db.query<{
    state: RunState;
    approved_by: string | null;
    created_by: string;
    refusal_reason: string | null;
    plan_id: PlanId;
  }>(LOCK_FOR_PUBLISH, runId);
  if (run === undefined) return null;
  if (run.state === "refused") return { state: "refused", reason: run.refusal_reason as string };
  if (run.state !== "approved" || run.approved_by !== approverId) return { state: run.state };

  const lostRight = refusalReason(await readRole(approverId), await readRole(run.created_by));
  const reason = lostRight ?? ((await planShrank(run.plan_id, readPlan)) ? SMALLER_PLAN : null);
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

// Step 14: the question for a period over 12 months (specs/step-14-tasks/research.md R9, R10;
// contracts/report-task-workflow.md steps 2 to 4b). The answer is recorded in the run first; the event
// only wakes the job, which takes the answer from the run, never from the event.

/** What a run waiting for its starter's answer is doing, and what it does once confirmed. */
export const ASKING_STEP = "waiting for the answer of the person who started it";
export const CONFIRMED_STEP = "confirmed: reading orders";

/** Why the job ended a run cancelled, as the task's status message gives it. */
export const DECLINED = "the person who started it declined the report";
export const NO_ANSWER = "no answer in time";

/** The starter's answer, as tasks/update records it. */
export type Answer = "confirmed" | "declined";

/**
 * $2 the run, $3 the step, $4 the hours to answer. Only a run building is asked, and only if its starter
 * hasn't confirmed it already (step 20: with its cost, before it began).
 */
const ASK = sql`
  UPDATE public.sales_reports
  SET state = 'awaiting_confirmation', step = $3, asked_at = now(), answer_by = now() + make_interval(hours => $4::int), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'building' AND answer IS NULL`;

/** $2 the run. */
const QUESTION = sql`
  SELECT state, answer_by FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid`;

/**
 * $2 the run, $3 the answer. One statement, so of two answers only the first is recorded. Only within
 * the window, too: "end wait" runs a moment after it ends and takes any answer recorded by then, so a
 * late answer must match nothing (FR-015).
 */
const RECORD_ANSWER = sql`
  UPDATE public.sales_reports SET answer = $3, answered_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'awaiting_confirmation' AND answer IS NULL AND answer_by > now()
  RETURNING run_id`;

/** $2 the run, $3 the answer that was recorded. */
const UNDO_ANSWER = sql`
  UPDATE public.sales_reports SET answer = NULL, answered_at = NULL, updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'awaiting_confirmation' AND answer = $3`;

/** $2 the run. Held while the starter's role is read and the answer taken, so a cancel and a second take wait their turn. */
const LOCK_FOR_ANSWER = sql`
  SELECT state, answer, created_by FROM public.sales_reports WHERE org_id = $1 AND run_id = $2::uuid FOR UPDATE`;

/** $2 the run, $3 the step. */
const CONFIRM = sql`
  UPDATE public.sales_reports SET state = 'building', step = $3, updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'awaiting_confirmation'`;

/** $2 the run, $3 the reason. The job ended it, so nobody is named as having cancelled it. */
const CANCEL_WAIT = sql`
  UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = $3, ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state = 'awaiting_confirmation'`;

/** What "ask for confirmation" left: the run's state, and the end of its answer window. */
export type Asked = { state: RunState; answerBy: string | null };

/**
 * "ask for confirmation": a run building moves to `awaiting_confirmation`, with 24 hours to answer. A
 * run asked already (the step run again), confirmed before it began (step 20) or no longer building
 * (cancelled meanwhile) is given back as it is. Null: the run isn't in this company's records.
 */
export async function askConfirmation(db: TenantDb, runId: string): Promise<Asked | null> {
  await db.query(ASK, runId, ASKING_STEP, ANSWER_HOURS);
  const [run] = await db.query<{ state: RunState; answer_by: Date | null }>(QUESTION, runId);
  if (run === undefined) return null;
  return { state: run.state, answerBy: run.answer_by === null ? null : run.answer_by.toISOString() };
}

/** tasks/update's record: the starter's answer, only while the run waits with none and its 24 hours aren't over. True when recorded. */
export async function recordAnswer(db: TenantDb, runId: string, answer: Answer): Promise<boolean> {
  return (await db.query(RECORD_ANSWER, runId, answer)).length > 0;
}

/** Takes back a record whose event couldn't be sent, so the starter can answer again (research R10). */
export async function undoAnswer(db: TenantDb, runId: string, answer: Answer): Promise<void> {
  await db.query(UNDO_ANSWER, runId, answer);
}

/**
 * "take answer" and "end wait", under the run's lock: a confirmation moves the run back to
 * `building`, a refusal ends it `cancelled`. With no answer recorded, a woken job keeps waiting, and a
 * wait that ended cancels the run, "no answer in time". A run no longer waiting is given back as it
 * is. Before any write, `readRole` reads the starter's role from D1 now (User Story 4): a starter who
 * is no longer a member ends the run cancelled, whatever the answer; a demotion doesn't matter, since
 * any member may start a report. If the role can't be read, the transaction rolls back and the step
 * is tried again. Null: the run isn't in this company's records.
 */
async function settleAnswer(db: TenantDb, runId: string, waitEnded: boolean, readRole: RoleReader): Promise<{ state: RunState } | null> {
  const [run] = await db.query<{ state: RunState; answer: Answer | null; created_by: string }>(LOCK_FOR_ANSWER, runId);
  if (run === undefined) return null;
  if (run.state !== "awaiting_confirmation") return { state: run.state };
  if (run.answer === null && !waitEnded) return { state: "awaiting_confirmation" };
  if ((await readRole(run.created_by)) === null) {
    await db.query(CANCEL_WAIT, runId, STARTER_NOT_MEMBER);
    return { state: "cancelled" };
  }
  if (run.answer === "confirmed") {
    await db.query(CONFIRM, runId, CONFIRMED_STEP);
    return { state: "building" };
  }
  if (run.answer === "declined") {
    await db.query(CANCEL_WAIT, runId, DECLINED);
    return { state: "cancelled" };
  }
  await db.query(CANCEL_WAIT, runId, NO_ANSWER);
  return { state: "cancelled" };
}

/** "take answer": the job was woken by the answer's event. */
export async function takeAnswer(db: TenantDb, runId: string, readRole: RoleReader): Promise<{ state: RunState } | null> {
  return settleAnswer(db, runId, false, readRole);
}

/** "end wait": the answer window ended. An answer recorded whose event never came is still taken. */
export async function endWait(db: TenantDb, runId: string, readRole: RoleReader): Promise<{ state: RunState } | null> {
  return settleAnswer(db, runId, true, readRole);
}

// Step 14: cancelling (specs/step-14-tasks/research.md R11). The run is cancelled in Neon first, then
// tasks/cancel terminates its instance; a terminate that fails still leaves the record right, since every
// step that writes checks the run's state first.

/** Why a run was cancelled, as the task's status message gives it. */
export const CANCELLED_BY_STARTER = "cancelled by the person who started it";
export const CANCELLED_BY_ADMIN = "cancelled by an admin";

/**
 * $2 the run, $3 who cancels it, $4 why. One statement from `building` or `awaiting_confirmation`: a
 * save, a take of the answer and a cancel each change the run with one conditional update, so the
 * first to commit wins and the others match no row (research R11).
 */
const CANCEL = sql`
  UPDATE public.sales_reports
  SET state = 'cancelled', step = 'cancelled', cancelled_by = $3, cancel_reason = $4, ended_at = now(), updated_at = now()
  WHERE org_id = $1 AND run_id = $2::uuid AND state IN ('building', 'awaiting_confirmation')
  RETURNING run_id`;

/** tasks/cancel's write: a run in progress ends `cancelled`. False: it was in another state, or isn't there. */
export async function cancelRun(db: TenantDb, runId: string, cancelledBy: string, reason: string): Promise<boolean> {
  return (await db.query(CANCEL, runId, cancelledBy, reason)).length > 0;
}
