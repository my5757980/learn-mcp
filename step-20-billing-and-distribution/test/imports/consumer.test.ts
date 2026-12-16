import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildBatches } from "../../src/imports/message";
import { applyBatch, markImportFailed } from "../../src/imports/store";
import { todayUtc } from "../../src/sales/periods";
import { CUSTOMER_ERROR, DATE_ERROR, PRODUCT_ERROR, QUANTITY_ERROR } from "../../src/shared/order-rules";
import { withTenant } from "../../src/tenancy/router";
import { tenantKey } from "../../src/tenant";
import {
  deliver,
  failedRow,
  failingRoleRead,
  importState,
  lastOrder,
  orderRow,
  ordersAfter,
  recordedRows,
  saveTestImport,
  withDatabaseDown,
} from "../helpers/imports";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "../helpers/pg";
import { samePlan } from "../helpers/plans";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// The import consumer (specs/step-12-queues/contracts/order-import-queue.md; research R7 to R12), in
// both tiers. Each test saves an import the way bulk_import_orders does, then delivers its batches by
// calling the Worker's queue handler itself (test/helpers/imports.ts), so every delivery is one the
// test chose. The rows are read back as the owner, straight from the company's own database.

const VALUES_DETAIL = "has 3 values; a row needs 4: order_date, customer_id, product_code and quantity";

/** `count` valid rows for a copy of fixture A, from row 2. */
const validRows = (count: number) =>
  Array.from({ length: count }, (_, i) => orderRow(i + 2, "2026-08-15", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient(), binding: "HYPERDRIVE" as const },
  {
    tier: "a dedicated company",
    make: () => newDedicatedCompany(),
    connect: () => saffronOwnerClient(),
    binding: "HYPERDRIVE_SAFFRON" as const,
  },
])("the import consumer in $tier", ({ make, connect, binding }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let admin: string;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    admin = (await personIn(company.orgId, "admin")).identity.userId;
  });

  afterAll(async () => {
    await owner.end();
  });

  describe("User Story 1", () => {
    it("writes valid rows as orders, exactly as create_order records one", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches } = await saveTestImport(company.orgId, admin, [
        orderRow(2, "2026-11-02", "1", "P-1", "3"),
        orderRow(3, "2026-11-03", "3", "P-3", "1"),
        orderRow(4, "2026-11-04", "2", "P-2", "2"),
      ]);

      const { ids, result } = await deliver(batches);
      expect(result.explicitAcks).toEqual(ids);
      expect(result.retryMessages).toEqual([]);

      // The company's next numbers in row order, the starter as created_by, the catalog's prices.
      const line = (product_code: string, quantity: number, unit_price: string) => [{ product_code, quantity, unit_price }];
      expect(await ordersAfter(owner, company.orgId, before)).toEqual([
        { order_id: before + 1, order_date: "2026-11-02", customer_id: 1, created_by: admin, stamped: true, lines: line("P-1", 3, "500.00") },
        { order_id: before + 2, order_date: "2026-11-03", customer_id: 3, created_by: admin, stamped: true, lines: line("P-3", 1, "800.00") },
        { order_id: before + 3, order_date: "2026-11-04", customer_id: 2, created_by: admin, stamped: true, lines: line("P-2", 2, "2000.00") },
      ]);
      expect(await recordedRows(owner, company.orgId, importId)).toEqual([
        { row_number: 2, outcome: "done", order_id: before + 1, reason_code: null, reason: null },
        { row_number: 3, outcome: "done", order_id: before + 2, reason_code: null, reason: null },
        { row_number: 4, outcome: "done", order_id: before + 3, reason_code: null, reason: null },
      ]);
    });

    it("records every row once: done with its order, or failed with its rule's reason", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches } = await saveTestImport(company.orgId, admin, [
        orderRow(2, "2026-11-02", "1", "P-1", "1"),
        orderRow(3, "2026-02-30", "1", "P-1", "1"),
        orderRow(4, "2999-01-01", "1", "P-1", "1"),
        orderRow(5, "2026-11-02", "abc", "P-1", "1"),
        orderRow(6, "2026-11-02", "1", "P 1", "1"),
        orderRow(7, "2026-11-02", "1", "P-1", "2.5"),
        orderRow(8, "2026-11-02", "99", "P-1", "1"),
        orderRow(9, "2026-11-02", "1", "P-99", "1"),
        { row: 10, problem: "values", detail: VALUES_DETAIL },
        { row: 11, problem: "quote", detail: "has a quote that isn't closed" },
      ]);

      await deliver(batches);

      expect(await recordedRows(owner, company.orgId, importId)).toEqual([
        { row_number: 2, outcome: "done", order_id: before + 1, reason_code: null, reason: null },
        failedRow(3, "order_date", DATE_ERROR),
        failedRow(4, "future_date", `order_date 2999-01-01 is after today (${todayUtc()}, UTC)`),
        failedRow(5, "customer_id", CUSTOMER_ERROR),
        failedRow(6, "product_code", PRODUCT_ERROR),
        failedRow(7, "quantity", QUANTITY_ERROR),
        failedRow(8, "unknown_customer", "customer 99 isn't one of this company's customers"),
        failedRow(9, "unknown_product", "product P-99 isn't in this company's catalog"),
        failedRow(10, "values", VALUES_DETAIL),
        failedRow(11, "quote", "has a quote that isn't closed"),
      ]);
      expect((await ordersAfter(owner, company.orgId, before)).map((order) => order.order_id)).toEqual([before + 1]);
    });

    it("writes two rows with the same values as two orders", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { batches } = await saveTestImport(company.orgId, admin, [
        orderRow(2, "2026-10-01", "2", "P-4", "6"),
        orderRow(3, "2026-10-01", "2", "P-4", "6"),
      ]);
      await deliver(batches);
      const orders = await ordersAfter(owner, company.orgId, before);
      expect(orders.map((order) => [order.order_id, order.customer_id, order.lines])).toEqual([
        [before + 1, 2, [{ product_code: "P-4", quantity: 6, unit_price: "150.00" }]],
        [before + 2, 2, [{ product_code: "P-4", quantity: 6, unit_price: "150.00" }]],
      ]);
    });

    it("moves the import from queued to running to finished, once, when its last row is recorded", async () => {
      const rows = Array.from({ length: 120 }, (_, i) => orderRow(i + 2, "2026-09-15", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));
      const { importId, batches } = await saveTestImport(company.orgId, admin, rows);
      expect(batches).toHaveLength(3);
      expect(await importState(owner, company.orgId, importId)).toEqual({ status: "queued", stop_reason: null, finished_at: null });

      await deliver([batches[0]]);
      expect(await importState(owner, company.orgId, importId)).toEqual({ status: "running", stop_reason: null, finished_at: null });
      await deliver([batches[1]]);
      expect(await importState(owner, company.orgId, importId)).toEqual({ status: "running", stop_reason: null, finished_at: null });

      await deliver([batches[2]]);
      const finished = await importState(owner, company.orgId, importId);
      expect(finished).toMatchObject({ status: "finished", stop_reason: null });
      expect(finished?.finished_at).toBeInstanceOf(Date);
      expect(await recordedRows(owner, company.orgId, importId)).toHaveLength(120);

      // Delivered again, the last batch finds every row recorded: the end time stays the first one.
      const orders = await lastOrder(owner, company.orgId);
      await deliver([batches[2]]);
      expect(await importState(owner, company.orgId, importId)).toEqual(finished);
      expect(await lastOrder(owner, company.orgId)).toBe(orders);
    });

    it("acknowledges a message that fails the schema, one for an unknown company and one for an import that doesn't exist, writing nothing", async () => {
      const before = await lastOrder(owner, company.orgId);
      const missing = crypto.randomUUID();
      const [unknown] = buildBatches({ orgId: company.orgId, userId: admin, requestId: "test-request" }, missing, [
        orderRow(2, "2026-11-02", "1", "P-1", "1"),
      ]);
      // A company whose tier, as cached, names a database this Worker has no binding for.
      const nowhere = uniqueOrgId("nowhere");
      await env.CACHE.put(tenantKey({ orgId: nowhere }, "tier"), JSON.stringify({ tier: "dedicated", binding: "HYPERDRIVE_UNKNOWN" }));
      const [unknownCompany] = buildBatches({ orgId: nowhere, userId: admin, requestId: "test-request" }, crypto.randomUUID(), [
        orderRow(2, "2026-11-02", "1", "P-1", "1"),
      ]);

      const { ids, result } = await deliver([{ v: 2, rows: [] }, "not even an object", unknownCompany, unknown]);
      expect(result.explicitAcks).toEqual(ids);
      expect(result.retryMessages).toEqual([]);
      expect(await lastOrder(owner, company.orgId)).toBe(before);
      expect(await recordedRows(owner, company.orgId, missing)).toEqual([]);
    });

    it("acknowledges a batch of a failed import, and writes nothing for it", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches, scope } = await saveTestImport(company.orgId, admin, [orderRow(2, "2026-11-02", "1", "P-1", "1")]);
      await withTenant(scope, env, "write", (db) => markImportFailed(db, importId));

      const { ids, result } = await deliver(batches);
      expect(result.explicitAcks).toEqual(ids);
      expect(await lastOrder(owner, company.orgId)).toBe(before);
      expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);
      const state = await importState(owner, company.orgId, importId);
      expect(state).toMatchObject({ status: "failed", stop_reason: "The import couldn't be queued." });
      expect(state?.finished_at).toBeInstanceOf(Date);
    });

    it("logs one line a message, company first, with the counts and never a row's values", async () => {
      const lines: string[] = [];
      const capture = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
      const log = vi.spyOn(console, "log").mockImplementation(capture);
      const error = vi.spyOn(console, "error").mockImplementation(capture);
      try {
        const { importId, batches, scope } = await saveTestImport(company.orgId, admin, [
          orderRow(2, "2026-11-02", "1", "P-1", "1"),
          orderRow(3, "2026-11-02", "zz-private-value", "P-1", "1"),
        ]);
        await deliver(batches, 2);
        const events = lines.filter((line) => line.includes('"import.'));
        expect(events).toHaveLength(1);
        expect(Object.keys(JSON.parse(events[0]))).toEqual(["org", "request", "import", "batch", "attempt", "event", "done", "failed"]);
        expect(JSON.parse(events[0])).toEqual({
          org: company.orgId,
          request: scope.requestId,
          import: importId,
          batch: 1,
          attempt: 2,
          event: "import.batch.written",
          done: 1,
          failed: 1,
        });
        expect(lines.join("\n")).not.toContain("zz-private-value");
      } finally {
        log.mockRestore();
        error.mockRestore();
      }
    });
  });

  describe("User Story 2", () => {
    it("imports 7 of 10 rows, and records the unknown customer, the future date and the quantity of 0", async () => {
      const before = await lastOrder(owner, company.orgId);
      const rows = Array.from({ length: 10 }, (_, i) => orderRow(i + 2, "2026-08-01", String((i % 3) + 1), "P-2", "1"));
      rows[2] = orderRow(4, "2026-08-01", "777", "P-2", "1");
      rows[5] = orderRow(7, "2999-12-31", "1", "P-2", "1");
      rows[8] = orderRow(10, "2026-08-01", "2", "P-2", "0");
      const { importId, batches } = await saveTestImport(company.orgId, admin, rows);

      await deliver(batches);

      const recorded = await recordedRows(owner, company.orgId, importId);
      expect(recorded.filter((row) => row.outcome === "failed")).toEqual([
        failedRow(4, "unknown_customer", "customer 777 isn't one of this company's customers"),
        failedRow(7, "future_date", `order_date 2999-12-31 is after today (${todayUtc()}, UTC)`),
        failedRow(10, "quantity", QUANTITY_ERROR),
      ]);
      // Done and failed add up to the rows queued, and each done row has its own new order.
      expect(recorded).toHaveLength(10);
      expect(recorded.filter((row) => row.outcome === "done").map((row) => row.order_id)).toEqual(
        Array.from({ length: 7 }, (_, i) => before + i + 1),
      );
      expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "finished" });
    });

    it("records an unknown product, and the parser's three problems, each with its reason", async () => {
      const long = "has a value of 5,321 characters; no value can be longer than 32";
      const { importId, batches } = await saveTestImport(company.orgId, admin, [
        orderRow(2, "2026-08-02", "1", "P-404", "1"),
        { row: 3, problem: "values", detail: VALUES_DETAIL },
        { row: 4, problem: "quote", detail: "has a quote that isn't closed" },
        { row: 5, problem: "long", detail: long },
      ]);

      await deliver(batches);

      expect(await recordedRows(owner, company.orgId, importId)).toEqual([
        failedRow(2, "unknown_product", "product P-404 isn't in this company's catalog"),
        failedRow(3, "values", VALUES_DETAIL),
        failedRow(4, "quote", "has a quote that isn't closed"),
        failedRow(5, "long", long),
      ]);
      // Every row failed, so the import is finished with no order.
      expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "finished" });
    });
  });

  describe("User Story 4", () => {
    it("writes one order per row when one batch is delivered three times, and changes no count", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(5));
      const orders = Array.from({ length: 5 }, (_, i) => before + i + 1);

      const deliveries = [];
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const { ids, result } = await deliver(batches, attempt);
        expect(result.explicitAcks, `delivery ${attempt}`).toEqual(ids);
        expect(result.retryMessages, `delivery ${attempt}`).toEqual([]);
        deliveries.push(await importState(owner, company.orgId, importId));
      }
      // The first delivery finished the import; the others changed nothing, its end time included.
      expect(deliveries[0]).toMatchObject({ status: "finished" });
      expect(deliveries[1]).toEqual(deliveries[0]);
      expect(deliveries[2]).toEqual(deliveries[0]);
      expect((await ordersAfter(owner, company.orgId, before)).map((order) => order.order_id)).toEqual(orders);
      expect((await recordedRows(owner, company.orgId, importId)).map((row) => row.order_id)).toEqual(orders);
    });

    it("retries a batch while the database is down, waiting 30 s, 2 min, then 5 min; back up, each row gets one order", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(3));
      const down = withDatabaseDown(binding);

      for (const [attempt, delaySeconds] of [[1, 30], [2, 120], [3, 300]]) {
        const { ids, result, retries } = await deliver(batches, attempt, { env: down });
        expect(result.retryMessages, `try ${attempt}`).toEqual([{ msgId: ids[0] }]);
        expect(result.explicitAcks, `try ${attempt}`).toEqual([]);
        expect(retries[0], `try ${attempt}`).toHaveBeenCalledWith({ delaySeconds });
      }
      expect(await lastOrder(owner, company.orgId)).toBe(before);
      expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);
      expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "queued" });

      const back = await deliver(batches, 4);
      expect(back.result.explicitAcks).toEqual(back.ids);
      expect((await recordedRows(owner, company.orgId, importId)).map((row) => row.order_id)).toEqual([before + 1, before + 2, before + 3]);
      expect(await lastOrder(owner, company.orgId)).toBe(before + 3);
    });

    it("retries a batch while D1 can't read the starter's role, writing nothing", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches } = await saveTestImport(company.orgId, admin, validRows(2));

      const { ids, result, retries } = await deliver(batches, 1, { env: failingRoleRead(admin) });
      expect(result.retryMessages).toEqual([{ msgId: ids[0] }]);
      expect(retries[0]).toHaveBeenCalledWith({ delaySeconds: 30 });
      expect(await lastOrder(owner, company.orgId)).toBe(before);
      expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);
    });

    it("retries only the message that failed, and acknowledges the other in the same delivery", async () => {
      const other = (await personIn(company.orgId, "admin")).identity.userId;
      const mine = await saveTestImport(company.orgId, admin, validRows(2));
      const theirs = await saveTestImport(company.orgId, other, validRows(2));

      const { ids, result } = await deliver([mine.batches[0], theirs.batches[0]], 1, { env: failingRoleRead(other) });
      expect(result.explicitAcks).toEqual([ids[0]]);
      expect(result.retryMessages).toEqual([{ msgId: ids[1] }]);
      expect(await recordedRows(owner, company.orgId, mine.importId)).toHaveLength(2);
      expect(await recordedRows(owner, company.orgId, theirs.importId)).toEqual([]);
    });

    it("writes two batches of one import at the same moment: each row once, and only one of them finishes the import", async () => {
      const before = await lastOrder(owner, company.orgId);
      const { importId, batches, scope } = await saveTestImport(company.orgId, admin, validRows(100));

      const outcomes = await Promise.all(
        batches.map((batch) => withTenant(scope, env, "write", (db) => applyBatch(db, batch, async () => "admin", samePlan, todayUtc()))),
      );
      expect(outcomes.map((outcome) => outcome.done)).toEqual([50, 50]);
      expect(outcomes.filter((outcome) => outcome.finished)).toHaveLength(1);
      expect((await ordersAfter(owner, company.orgId, before)).map((order) => order.order_id)).toEqual(
        Array.from({ length: 100 }, (_, i) => before + i + 1),
      );
      const recorded = await recordedRows(owner, company.orgId, importId);
      expect(recorded).toHaveLength(100);
      expect(new Set(recorded.map((row) => row.order_id)).size).toBe(100);
      expect(await importState(owner, company.orgId, importId)).toMatchObject({ status: "finished" });
    });
  });
});
