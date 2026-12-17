import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { vi } from "vitest";
import { type ImportRow, buildBatches } from "../../src/imports/message";
import { saveImport } from "../../src/imports/store";
import type { PlanId } from "../../src/billing/store";
import worker from "../../src/index";
import { queueNames } from "../../src/shared/resource-names";
import { type TenantScope, withTenant } from "../../src/tenancy/router";
import { resolveTier } from "../../src/tenancy/tier";

// Step 12: what the import tests share (test/imports/, test/tenancy/cross-tenant.test.ts). An import
// is saved the way bulk_import_orders saves one, and its batches are delivered by calling the
// Worker's queue handler directly, so every delivery is one the test chose and nothing reaches the
// local queue. What the batches wrote is read back as the database's owner, who isn't held by the
// rules, from the company's own database.

/** A data row as the parser makes it. */
export const orderRow = (row: number, order_date: string, customer_id: string, product_code: string, quantity: string): ImportRow => ({
  row,
  order_date,
  customer_id,
  product_code,
  quantity,
});

/**
 * An import saved as bulk_import_orders saves one, and its batches, not yet delivered. It began on the free
 * plan unless given, which no plan is smaller than, so the run-time plan check never stops it.
 */
export async function saveTestImport(orgId: string, userId: string, rows: ImportRow[], planId: PlanId = "free") {
  const importId = crypto.randomUUID();
  const requestId = `test-${crypto.randomUUID()}`;
  const scope: TenantScope = { orgId, requestId, tier: await resolveTier(env, { orgId, requestId }) };
  const batches = buildBatches({ orgId, userId, requestId }, importId, rows);
  await withTenant(scope, env, "write", (db) =>
    saveImport(db, { importId, createdBy: userId, requestId, rowsTotal: rows.length, batchesTotal: batches.length, planId }),
  );
  return { importId, batches, scope };
}

/** Where a delivery goes: the main queue unless given, with the Worker's env unless given. */
export interface DeliverOptions {
  queue?: string;
  /** A copy of the env with a binding broken (withDatabaseDown, failingRoleRead). */
  env?: Env;
}

/** Delivers the bodies as one batch, as the queue would on the given try. */
export async function deliver(bodies: unknown[], attempts = 1, options: DeliverOptions = {}) {
  const messages = bodies.map((body) => ({ id: crypto.randomUUID(), timestamp: new Date(), attempts, body }));
  const batch = createMessageBatch(options.queue ?? queueNames(env.WORKER_NAME).orderImports, messages);
  // Each message's retry() is watched, so a test can see the wait it asked for: the test queue
  // records which messages were retried, but not their delays. The real retry() still runs.
  const retries = batch.messages.map((message) => vi.spyOn(message, "retry"));
  // The handler takes no ExecutionContext; getQueueResult still needs one to wait on.
  const ctx = createExecutionContext();
  await worker.queue(batch, options.env ?? env);
  return { ids: messages.map((message) => message.id), result: await getQueueResult(batch, ctx), batch, retries };
}

/** A copy of the Worker's env whose database binding points at a closed port: the database is down. */
export function withDatabaseDown(binding: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON"): Env {
  const url = new URL(env.TEST_OWNER_DATABASE_URL);
  url.username = "stockroom_app";
  url.port = "1";
  return { ...env, [binding]: { connectionString: url.toString() } as Hyperdrive };
}

/** A copy of the Worker's env whose D1 fails one person's role read, as an outage would; every other read works. */
export function failingRoleRead(userId: string): Env {
  const DB = {
    prepare: (query: string) => {
      const statement = env.DB.prepare(query);
      return {
        bind: (...values: unknown[]) =>
          values.includes(userId)
            ? { first: () => Promise.reject(new Error("D1_ERROR: Network connection lost.")) }
            : statement.bind(...values),
      };
    },
  } as unknown as D1Database;
  return { ...env, DB };
}

/** The company's highest order number. */
export async function lastOrder(owner: pg.Client, orgId: string): Promise<number> {
  const { rows } = await owner.query("SELECT coalesce(max(order_id), 0)::int AS n FROM public.orders WHERE org_id = $1", [orgId]);
  return rows[0].n;
}

/** The company's orders, counted. */
export async function orderCount(owner: pg.Client, orgId: string): Promise<number> {
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]);
  return rows[0].n;
}

/** The company's orders numbered above `after`, with their lines. */
export async function ordersAfter(owner: pg.Client, orgId: string, after: number) {
  const { rows } = await owner.query(
    `SELECT o.order_id, to_char(o.order_date, 'YYYY-MM-DD') AS order_date, o.customer_id, o.created_by,
            o.created_at IS NOT NULL AS stamped,
            (SELECT json_agg(json_build_object('product_code', i.product_code, 'quantity', i.quantity, 'unit_price', i.unit_price::text)
                             ORDER BY i.product_code)
               FROM public.order_items AS i WHERE i.org_id = o.org_id AND i.order_id = o.order_id) AS lines
       FROM public.orders AS o WHERE o.org_id = $1 AND o.order_id > $2 ORDER BY o.order_id`,
    [orgId, after],
  );
  return rows;
}

/** One import_rows record, as the tests compare them. */
export interface RecordedRow {
  row_number: number;
  outcome: string;
  order_id: number | null;
  reason_code: string | null;
  reason: string | null;
}

/** What import_rows holds for the import, by row number. */
export async function recordedRows(owner: pg.Client, orgId: string, importId: string): Promise<RecordedRow[]> {
  const { rows } = await owner.query<RecordedRow>(
    `SELECT row_number, outcome, order_id, reason_code, reason FROM public.import_rows
      WHERE org_id = $1 AND import_id = $2 ORDER BY row_number`,
    [orgId, importId],
  );
  return rows;
}

/** A failed row record, as recordedRows returns it. */
export const failedRow = (row_number: number, reason_code: string, reason: string): RecordedRow => ({
  row_number,
  outcome: "failed",
  order_id: null,
  reason_code,
  reason,
});

/** The import's state. */
export async function importState(owner: pg.Client, orgId: string, importId: string) {
  const { rows } = await owner.query(
    "SELECT status, stop_reason, finished_at FROM public.imports WHERE org_id = $1 AND import_id = $2",
    [orgId, importId],
  );
  return rows[0] as { status: string; stop_reason: string | null; finished_at: Date | null } | undefined;
}
