// The import records and the batch writer (specs/step-12-queues/data-model.md; research R6 to R12).
//
// Every function here runs inside one withTenant transaction for the company in the envelope, so the
// rules keep each import, row record and order inside that company. applyBatch is the consumer's
// whole write: under the import's lock it skips rows already recorded, re-checks the starter's
// rights, writes the valid rows as orders the way create_order writes one, records every row, and
// finishes the import when its last row is recorded. If any statement fails, the transaction rolls
// back and nothing of the batch is saved, so a retry starts from the same place.

import { type PlanReader, planShrank } from "../billing/run-time-plan";
import type { PlanId } from "../billing/store";
import { recordThresholdEvent } from "../events/outbox";
import { type TenantDb, sql } from "../sales/db";
import { FIND_PRODUCTS, LOCK_ORDER_NUMBERS, NEXT_ORDER_NUMBER } from "../sales/orders";
import { settingsFrom } from "../tenancy/settings";
import type { Role } from "../tenant";
import { type ImportBatch, isProblemRow } from "./message";
import { type CheckedOrder, GAVE_UP, type ReasonCode, checkRow, unknownCustomer, unknownProduct } from "./rows";

/** The reason a `failed` import gives: its batches never reached the queue (FR-009). */
export const FAILED_REASON = "The import couldn't be queued.";

/** Why an import stops: its starter lost the right to import, or its company the plan (AGENTS.md, authority at run time). */
export const NOT_A_MEMBER = "The person who started this import is no longer a member of this company.";
export const NOT_AN_ADMIN = "The person who started this import is no longer an admin of this company.";
/** Step 20: or its company no longer has the plan the import began on. */
export const ON_SMALLER_PLAN = "The company moved to a smaller plan after this import started.";

/** $2 the import ID, $3 the starter, $4 the request, $5 the rows, $6 the batches, $7 the plan. */
const INSERT_IMPORT = sql`
  INSERT INTO public.imports (org_id, import_id, created_by, request_id, status, rows_total, batches_total, plan_id)
  VALUES ($1, $2::uuid, $3, $4, 'queued', $5, $6, $7)`;

/** $2 the import ID, $3 the reason. An import that already finished or stopped keeps its state. */
const MARK_FAILED = sql`
  UPDATE public.imports SET status = 'failed', stop_reason = $3, finished_at = now()
  WHERE org_id = $1 AND import_id = $2::uuid AND status IN ('queued', 'running')`;

/**
 * $2 the import ID. The lock makes the batches of one import take turns (research R8): it is taken
 * first, before the company's order-number lock, and create_order takes only the second, so nothing
 * can wait in a circle.
 */
const LOCK_IMPORT = sql`
  SELECT created_by, status, stop_reason, plan_id FROM public.imports
  WHERE org_id = $1 AND import_id = $2::uuid
  FOR UPDATE`;

/** $2 the import ID, $3 the batch's row numbers: those already recorded. */
const RECORDED_ROWS = sql`
  SELECT row_number FROM public.import_rows
  WHERE org_id = $1 AND import_id = $2::uuid AND row_number = ANY($3::int[])`;

/** $2 the import ID, $3 the reason. A stop is final: rights given back don't restart it. */
const STOP_IMPORT = sql`
  UPDATE public.imports SET status = 'stopped', stop_reason = $3
  WHERE org_id = $1 AND import_id = $2::uuid AND status IN ('queued', 'running')`;

/** $2 the import ID. */
const START_RUNNING = sql`
  UPDATE public.imports SET status = 'running'
  WHERE org_id = $1 AND import_id = $2::uuid AND status = 'queued'`;

/** $2 the customer numbers, as an array: those that are the company's own. */
const FIND_CUSTOMERS = sql`
  SELECT customer_id FROM public.customers WHERE org_id = $1 AND customer_id = ANY($2::int[])`;

/** $2 who recorded them, then the numbers, dates and customers, as three arrays in row order. */
const INSERT_ORDERS = sql`
  INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_by)
  SELECT $1, o.order_id, o.order_date, o.customer_id, $2
  FROM unnest($3::int[], $4::date[], $5::int[]) AS o (order_id, order_date, customer_id)`;

/**
 * $2 the order numbers, $3 the product codes, $4 the quantities. Each line's price is copied from
 * products.list_price by the INSERT itself, as create_order does, so no price ever comes from a file.
 */
const INSERT_ORDER_LINES = sql`
  INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
  SELECT p.org_id, l.order_id, p.product_code, l.quantity, p.list_price
  FROM unnest($2::int[], $3::text[], $4::int[]) AS l (order_id, product_code, quantity)
  JOIN public.products AS p ON p.org_id = $1 AND p.product_code = l.product_code
  RETURNING order_id`;

/**
 * $2 the import ID, then five arrays of the same length: row numbers, outcomes, orders, codes and
 * reasons. No ON CONFLICT: if a row were ever recorded twice, the whole batch would roll back,
 * orders included, and the retry would skip the row (research R8).
 */
const INSERT_ROW_RECORDS = sql`
  INSERT INTO public.import_rows (org_id, import_id, row_number, outcome, order_id, reason_code, reason)
  SELECT $1, $2::uuid, r.row_number, r.outcome, r.order_id, r.reason_code, r.reason
  FROM unnest($3::int[], $4::text[], $5::int[], $6::text[], $7::text[]) AS r (row_number, outcome, order_id, reason_code, reason)`;

/**
 * $2 the import ID. Run under the import's lock after recording, so exactly one batch sees the last
 * row recorded (research R12). A stopped import keeps its state and gets its end time; a failed one
 * already has its end time.
 */
const FINISH_CHECK = sql`
  UPDATE public.imports AS i
  SET status = CASE WHEN i.status IN ('queued', 'running') THEN 'finished' ELSE i.status END,
      finished_at = now()
  WHERE i.org_id = $1 AND i.import_id = $2::uuid AND i.finished_at IS NULL AND i.status <> 'failed'
    AND (SELECT count(*) FROM public.import_rows AS r WHERE r.org_id = $1 AND r.import_id = $2::uuid) >= i.rows_total
  RETURNING i.status`;

/** A new import, as bulk_import_orders saves it before its batches are sent. */
export interface NewImport {
  importId: string;
  createdBy: string;
  requestId: string;
  rowsTotal: number;
  batchesTotal: number;
  /** Step 20: the plan the company was on. The import stops if the company moves to a smaller one. */
  planId: PlanId;
}

/** Saves the import as `queued`, so every batch finds it. */
export async function saveImport(db: TenantDb, input: NewImport): Promise<void> {
  await db.query(INSERT_IMPORT, input.importId, input.createdBy, input.requestId, input.rowsTotal, input.batchesTotal, input.planId);
}

/** Marks an import whose batches couldn't be sent as `failed`; its batches then write nothing. */
export async function markImportFailed(db: TenantDb, importId: string): Promise<void> {
  await db.query(MARK_FAILED, importId, FAILED_REASON);
}

/** What a batch did, for the log line (contracts/order-import-queue.md). */
export interface BatchOutcome {
  event: "unknown_import" | "import_failed" | "repeat" | "stopped" | "refused" | "written";
  /** Rows written as orders by this batch. */
  done: number;
  /** Rows recorded as failed by this batch. */
  failed: number;
  /** Whether this batch recorded the import's last row. */
  finished: boolean;
  /** For unknown_import: no such import in the company, or one started by another person. */
  why?: "not_found" | "starter_mismatch";
  /** Step 15: the events this batch raised (at most one sales.threshold_reached), to publish after commit. */
  eventIds?: string[];
}

/** One import_rows record. */
interface RowRecord {
  row: number;
  outcome: "done" | "failed";
  orderId: number | null;
  code: ReasonCode | null;
  reason: string | null;
}

const failure = (row: number, code: ReasonCode, reason: string): RowRecord => ({ row, outcome: "failed", orderId: null, code, reason });

/**
 * The consumer's write for one batch (research R7 step 4), in a write transaction for the
 * envelope's company. `readRole` reads the starter's role from D1 (null when they are no longer a
 * member). It is called once the import's lock is held, right before anything is written, so a
 * demotion while the batch waited for the database or the lock is seen (Codex review, 2026-12-09).
 * Step 20: `readPlan` reads the company's plan at the same point. If either fails, the transaction
 * rolls back and the batch is tried again. `today` is the day in UTC that every row is checked against.
 */
export async function applyBatch(
  db: TenantDb,
  batch: ImportBatch,
  readRole: () => Promise<Role | null>,
  readPlan: PlanReader,
  today: string,
): Promise<BatchOutcome> {
  const importId = batch.import_id;
  const nothing = (event: BatchOutcome["event"]): BatchOutcome => ({ event, done: 0, failed: 0, finished: false });

  // 1. The import, locked. Another company's import is hidden by the rules, so it looks the same as
  // one that doesn't exist; one started by someone else is treated the same way.
  const [found] = await db.query<{ created_by: string; status: string; stop_reason: string | null; plan_id: PlanId }>(LOCK_IMPORT, importId);
  if (found === undefined) return { ...nothing("unknown_import"), why: "not_found" };
  if (found.created_by !== batch.envelope.userId) return { ...nothing("unknown_import"), why: "starter_mismatch" };
  // 2. Its batches couldn't be queued: whatever arrives anyway writes nothing.
  if (found.status === "failed") return nothing("import_failed");

  // 3. Only the rows not recorded yet: a batch delivered again writes nothing twice.
  const rows = await unrecorded(db, batch);
  if (rows.length === 0) return { ...nothing("repeat"), finished: await finishCheck(db, importId) };

  // 4. A stopped import's other rows fail with its reason.
  if (found.status === "stopped") {
    const reason = found.stop_reason ?? NOT_AN_ADMIN;
    await recordRows(db, importId, rows.map((row) => failure(row.row, "stopped", reason)));
    return { event: "stopped", done: 0, failed: rows.length, finished: await finishCheck(db, importId) };
  }

  // 5. Authority at run time: the role read now, under the lock and before any write, decides,
  // never the one the import began with. Step 20: so does the plan, and a company that cancelled
  // meanwhile gets no more rows.
  const refusal = await stopReason(await readRole(), found.plan_id, readPlan);
  if (refusal !== undefined) {
    await db.query(STOP_IMPORT, importId, refusal);
    await recordRows(db, importId, rows.map((row) => failure(row.row, "stopped", refusal)));
    return { event: "refused", done: 0, failed: rows.length, finished: await finishCheck(db, importId) };
  }

  // 6. create_order's rules, row by row, then the company's own customers and products, once for
  // the whole batch.
  const records: RowRecord[] = [];
  const checked: { row: number; order: CheckedOrder }[] = [];
  for (const row of rows) {
    if (isProblemRow(row)) {
      records.push(failure(row.row, row.problem, row.detail));
      continue;
    }
    const check = checkRow(row, today);
    if (check.ok) checked.push({ row: row.row, order: check.order });
    else records.push(failure(row.row, check.code, check.reason));
  }
  const toWrite = await knownOnly(db, checked, records);

  // The valid rows become orders in bulk, numbered in row order under the company's lock.
  let eventIds: string[] = [];
  if (toWrite.length > 0) {
    await db.query(LOCK_ORDER_NUMBERS);
    const [{ order_id: first }] = await db.query<{ order_id: number }>(NEXT_ORDER_NUMBER);
    const orderIds = toWrite.map((_, index) => first + index);
    await db.query(
      INSERT_ORDERS,
      batch.envelope.userId,
      orderIds,
      toWrite.map(({ order }) => order.order_date),
      toWrite.map(({ order }) => order.customer_id),
    );
    const lines = await db.query<{ order_id: number }>(
      INSERT_ORDER_LINES,
      orderIds,
      toWrite.map(({ order }) => order.product_code),
      toWrite.map(({ order }) => order.quantity),
    );
    // Every product was found just now under this transaction; a missing line would mean an order
    // without lines, so the batch is rolled back and tried again instead.
    if (lines.length !== toWrite.length) throw new Error("An order line was not written; the batch is rolled back.");
    toWrite.forEach(({ row }, index) => records.push({ row, outcome: "done", orderId: orderIds[index], code: null, reason: null }));
    // Step 15 (specs/step-15-events/contracts/events-extension.md): imported orders are past orders,
    // so they raise no order.created. A batch with an order in the current UTC month may take the
    // month's sales to the playbook's target: at most one sales.threshold_reached, under the order
    // lock this batch holds, in the same transaction.
    if (toWrite.some(({ order }) => order.order_date.slice(0, 7) === today.slice(0, 7))) {
      const { currency } = await settingsFrom(db);
      eventIds = await recordThresholdEvent(db, { userId: batch.envelope.userId, requestId: batch.envelope.requestId }, currency, today);
    }
  }

  await recordRows(db, importId, records);
  await db.query(START_RUNNING, importId);
  return {
    event: "written",
    done: toWrite.length,
    failed: records.length - toWrite.length,
    finished: await finishCheck(db, importId),
    eventIds,
  };
}

/** Why an import must stop now, or undefined when its starter may still import on the company's plan. */
async function stopReason(role: Role | null, startedOn: PlanId, readPlan: PlanReader): Promise<string | undefined> {
  if (role === null) return NOT_A_MEMBER;
  if (role !== "admin") return NOT_AN_ADMIN;
  return (await planShrank(startedOn, readPlan)) ? ON_SMALLER_PLAN : undefined;
}

/**
 * The checked rows whose customer and product are the company's own. The others are added to
 * `records` as failed: the customer first, as the columns go. Another company's customer or product
 * gets the same reason as one that exists nowhere.
 */
async function knownOnly(
  db: TenantDb,
  checked: { row: number; order: CheckedOrder }[],
  records: RowRecord[],
): Promise<{ row: number; order: CheckedOrder }[]> {
  if (checked.length === 0) return [];
  const customerIds = [...new Set(checked.map(({ order }) => order.customer_id))];
  const productCodes = [...new Set(checked.map(({ order }) => order.product_code))];
  const customers = new Set((await db.query<{ customer_id: number }>(FIND_CUSTOMERS, customerIds)).map((row) => row.customer_id));
  const products = new Set((await db.query<{ product_code: string }>(FIND_PRODUCTS, productCodes)).map((row) => row.product_code));
  return checked.filter(({ row, order }) => {
    if (!customers.has(order.customer_id)) records.push(failure(row, "unknown_customer", unknownCustomer(order.customer_id)));
    else if (!products.has(order.product_code)) records.push(failure(row, "unknown_product", unknownProduct(order.product_code)));
    else return true;
    return false;
  });
}

/** What the dead-letter consumer did with a batch (contracts/order-import-queue.md). */
export interface GiveUpOutcome {
  event: "unknown_import" | "import_failed" | "gave_up";
  /** Rows recorded as failed (`gave_up`) by this batch. */
  failed: number;
  /** Whether this batch recorded the import's last row. */
  finished: boolean;
  /** For unknown_import: no such import in the company, or one started by another person. */
  why?: "not_found" | "starter_mismatch";
}

/**
 * The dead-letter consumer's write (research R11, FR-017): under the import's lock, every row of a
 * batch that failed all its tries and isn't recorded yet is recorded as failed (`gave_up`), so the
 * import can finish. It writes no order, so the starter's role isn't read. The import is matched as
 * applyBatch matches it, and a failed import's batches write nothing (FR-009).
 */
export async function giveUpRows(db: TenantDb, batch: ImportBatch): Promise<GiveUpOutcome> {
  const importId = batch.import_id;
  const nothing = (event: GiveUpOutcome["event"]): GiveUpOutcome => ({ event, failed: 0, finished: false });
  const [found] = await db.query<{ created_by: string; status: string }>(LOCK_IMPORT, importId);
  if (found === undefined) return { ...nothing("unknown_import"), why: "not_found" };
  if (found.created_by !== batch.envelope.userId) return { ...nothing("unknown_import"), why: "starter_mismatch" };
  if (found.status === "failed") return nothing("import_failed");

  const records = (await unrecorded(db, batch)).map((row) => failure(row.row, "gave_up", GAVE_UP));
  await recordRows(db, importId, records);
  if (records.length > 0) await db.query(START_RUNNING, importId);
  return { event: "gave_up", failed: records.length, finished: await finishCheck(db, importId) };
}

/** The batch's rows not recorded yet: a batch delivered again writes nothing twice (research R8). */
async function unrecorded(db: TenantDb, batch: ImportBatch): Promise<ImportBatch["rows"]> {
  const numbers = batch.rows.map((row) => row.row);
  const recorded = new Set((await db.query<{ row_number: number }>(RECORDED_ROWS, batch.import_id, numbers)).map((row) => row.row_number));
  return batch.rows.filter((row) => !recorded.has(row.row));
}

/** Records the rows in one statement. */
async function recordRows(db: TenantDb, importId: string, records: RowRecord[]): Promise<void> {
  if (records.length === 0) return;
  await db.query(
    INSERT_ROW_RECORDS,
    importId,
    records.map((record) => record.row),
    records.map((record) => record.outcome),
    records.map((record) => record.orderId),
    records.map((record) => record.code),
    records.map((record) => record.reason),
  );
}

/** Finishes the import if its last row is now recorded; true when this call finished it. */
async function finishCheck(db: TenantDb, importId: string): Promise<boolean> {
  return (await db.query(FINISH_CHECK, importId)).length > 0;
}

// ---- Reading an import (get_import_status; research R13) ----

/** An import's states (data-model.md). */
export const IMPORT_STATES = ["queued", "running", "finished", "stopped", "failed"] as const;
export type ImportState = (typeof IMPORT_STATES)[number];

/** The most failed rows a status lists one by one; the rest are counted by reason. */
export const LISTED_FAILURES = 10;

// The import's columns as the status shows them, the same in both queries. The times leave as UTC
// text, so no time zone can shift them.

/** $2 the caller, $3 the import ID: the import only if the caller started it. */
const FIND_IMPORT = sql`
  SELECT import_id, status, stop_reason, rows_total,
         to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
         to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at
  FROM public.imports
  WHERE org_id = $1 AND created_by = $2 AND import_id = $3::uuid`;

/** $2 the caller: the import they started last. */
const LATEST_IMPORT = sql`
  SELECT import_id, status, stop_reason, rows_total,
         to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
         to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at
  FROM public.imports
  WHERE org_id = $1 AND created_by = $2
  ORDER BY created_at DESC, import_id DESC
  LIMIT 1`;

/** $2 the import ID: its row records counted by outcome and reason. */
const COUNT_ROWS = sql`
  SELECT outcome, reason_code, count(*)::int AS n FROM public.import_rows
  WHERE org_id = $1 AND import_id = $2::uuid
  GROUP BY outcome, reason_code`;

/** $2 the import ID: its first failed rows by row number. */
const FIRST_FAILURES = sql`
  SELECT row_number, reason_code, reason FROM public.import_rows
  WHERE org_id = $1 AND import_id = $2::uuid AND outcome = 'failed'
  ORDER BY row_number
  LIMIT 10`;

/** One of the caller's imports, as get_import_status shows it (contracts/mcp-tools.md). */
export interface ImportStatus {
  import_id: string;
  status: ImportState;
  started_at: string;
  finished_at: string | null;
  rows_total: number;
  rows_done: number;
  rows_failed: number;
  rows_waiting: number;
  stop_reason: string | null;
  /** The first failed rows by row number, with their codes, so the rest can be counted by reason. */
  failures: { row: number; code: ReasonCode; reason: string }[];
  /** Every failed row, counted by reason, the most common first. */
  failures_by_reason: { code: ReasonCode; count: number }[];
}

/**
 * The caller's import with this ID, or the one they started last when there is no ID; undefined
 * when there is none. It is matched on the starter too, so another person's import is as unknown as
 * one that doesn't exist, and the rules hide every other company's (FR-020). Run read-only.
 */
export async function readStatus(db: TenantDb, createdBy: string, importId?: string): Promise<ImportStatus | undefined> {
  type Found = Pick<ImportStatus, "import_id" | "status" | "stop_reason" | "rows_total" | "started_at" | "finished_at">;
  const [found] =
    importId === undefined
      ? await db.query<Found>(LATEST_IMPORT, createdBy)
      : await db.query<Found>(FIND_IMPORT, createdBy, importId);
  if (found === undefined) return undefined;

  const counts = await db.query<{ outcome: "done" | "failed"; reason_code: ReasonCode | null; n: number }>(COUNT_ROWS, found.import_id);
  const failures = await db.query<{ row_number: number; reason_code: ReasonCode; reason: string }>(FIRST_FAILURES, found.import_id);
  const done = counts.filter((count) => count.outcome === "done").reduce((sum, count) => sum + count.n, 0);
  const byReason = counts
    .filter((count) => count.outcome === "failed")
    .map((count) => ({ code: count.reason_code as ReasonCode, count: count.n }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));
  const failed = byReason.reduce((sum, reason) => sum + reason.count, 0);
  return {
    ...found,
    rows_done: done,
    rows_failed: failed,
    rows_waiting: Math.max(found.rows_total - done - failed, 0),
    failures: failures.map((row) => ({ row: row.row_number, code: row.reason_code, reason: row.reason })),
    failures_by_reason: byReason,
  };
}
