import { describe, expect, it } from "vitest";
import {
  type ImportRow,
  ImportBatch,
  MAX_MESSAGE_BYTES,
  MAX_SEND_BYTES,
  buildBatches,
  fitsOneSend,
  measureBatches,
} from "../../src/imports/message";

// The order-import message (specs/step-12-queues/contracts/order-import-queue.md; research R5): one
// schema for what bulk_import_orders sends and what the consumer accepts, how an import is split into
// batches of 50 rows, and the size check that keeps an import to one send.

const ENVELOPE = { orgId: "fixture-b", userId: "admin_b", requestId: "request-1" };
const IMPORT_ID = "4f9c1f8e-8a4b-4c1d-9e2f-0a1b2c3d4e5f";

/** A data row with valid-looking values, numbered as the file's line. */
const orderRow = (row: number, customer = "1"): ImportRow => ({
  row,
  order_date: "2026-11-02",
  customer_id: customer,
  product_code: "P-1",
  quantity: "3",
});

const GOOD = {
  v: 1,
  envelope: ENVELOPE,
  import_id: IMPORT_ID,
  batch: 1,
  batches: 1,
  rows: [orderRow(2), { row: 4, problem: "values", detail: "Expected 4 values, found 3." }],
};

describe("ImportBatch", () => {
  it("accepts a good message, with data rows and problem rows", () => {
    expect(ImportBatch.safeParse(GOOD).success).toBe(true);
  });

  it.each([
    ["an unknown key", { ...GOOD, extra: true }],
    ["a role in the envelope", { ...GOOD, envelope: { ...ENVELOPE, role: "admin" } }],
    ["an email in the envelope", { ...GOOD, envelope: { ...ENVELOPE, email: "someone@example.com" } }],
    ["a company ID with a space", { ...GOOD, envelope: { ...ENVELOPE, orgId: "fixture b" } }],
    ["a company ID over 64 characters", { ...GOOD, envelope: { ...ENVELOPE, orgId: "a".repeat(65) } }],
    ["a user ID with a slash", { ...GOOD, envelope: { ...ENVELOPE, userId: "a/b" } }],
    ["an empty request ID", { ...GOOD, envelope: { ...ENVELOPE, requestId: "" } }],
    ["a request ID over 64 characters", { ...GOOD, envelope: { ...ENVELOPE, requestId: "r".repeat(65) } }],
    ["no envelope", { ...GOOD, envelope: undefined }],
    ["version 2", { ...GOOD, v: 2 }],
    ["an import ID that isn't a UUID", { ...GOOD, import_id: "import-1" }],
    ["batch 0", { ...GOOD, batch: 0 }],
    ["21 batches", { ...GOOD, batch: 1, batches: 21 }],
    ["a batch number over the batch count", { ...GOOD, batch: 2, batches: 1 }],
    ["no rows", { ...GOOD, rows: [] }],
    ["51 rows", { ...GOOD, rows: Array.from({ length: 51 }, (_, i) => orderRow(i + 2)) }],
    ["the same row number twice", { ...GOOD, rows: [orderRow(2), orderRow(2)] }],
    ["the header's row number", { ...GOOD, rows: [orderRow(1)] }],
    ["a row number that isn't whole", { ...GOOD, rows: [orderRow(2.5)] }],
    ["a value over 100 characters", { ...GOOD, rows: [orderRow(2, "x".repeat(101))] }],
    ["a row with a value missing", { ...GOOD, rows: [{ row: 2, order_date: "2026-11-02", customer_id: "1", product_code: "P-1" }] }],
    ["a row with an extra value", { ...GOOD, rows: [{ ...orderRow(2), unit_price: "5" }] }],
    ["a number for a value", { ...GOOD, rows: [{ ...orderRow(2), quantity: 3 }] }],
    ["an unknown problem", { ...GOOD, rows: [{ row: 2, problem: "encoding", detail: "Bad bytes." }] }],
    ["a problem detail over 100 characters", { ...GOOD, rows: [{ row: 2, problem: "quote", detail: "d".repeat(101) }] }],
    ["a problem row with values too", { ...GOOD, rows: [{ ...orderRow(2), problem: "values", detail: "Expected 4 values." }] }],
  ])("refuses %s", (_name, message) => {
    expect(ImportBatch.safeParse(message).success).toBe(false);
  });
});

describe("buildBatches", () => {
  const rows = Array.from({ length: 120 }, (_, i) => orderRow(i + 2, String(i + 1)));
  const batches = buildBatches(ENVELOPE, IMPORT_ID, rows);

  it("splits 120 rows into batches of 50, 50 and 20, numbered 1 to 3 of 3", () => {
    expect(batches.map((batch) => batch.rows.length)).toEqual([50, 50, 20]);
    expect(batches.map((batch) => [batch.batch, batch.batches])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("keeps every row and its number, in order", () => {
    expect(batches.flatMap((batch) => batch.rows)).toEqual(rows);
  });

  it("gives every batch the same envelope and import ID, and each one passes the schema", () => {
    for (const batch of batches) {
      expect(batch).toMatchObject({ v: 1, envelope: ENVELOPE, import_id: IMPORT_ID });
      expect(ImportBatch.safeParse(batch).success).toBe(true);
    }
  });

  it("makes one batch of a single row", () => {
    expect(buildBatches(ENVELOPE, IMPORT_ID, [orderRow(2)])).toEqual([
      { v: 1, envelope: ENVELOPE, import_id: IMPORT_ID, batch: 1, batches: 1, rows: [orderRow(2)] },
    ]);
  });
});

describe("measureBatches", () => {
  it("counts each message as the UTF-8 bytes of its JSON, plus 100 for the queue's own data", () => {
    const [ascii] = buildBatches(ENVELOPE, IMPORT_ID, [orderRow(2, "e".repeat(10))]);
    const [accented] = buildBatches(ENVELOPE, IMPORT_ID, [orderRow(2, "é".repeat(10))]);
    const measured = measureBatches([ascii, accented]);
    // ASCII JSON has one byte a character; "é" takes two bytes in UTF-8.
    expect(measured.sizes[0]).toBe(JSON.stringify(ascii).length + 100);
    expect(measured.sizes[1]).toBe(measured.sizes[0] + 10);
    expect(measured.total).toBe(measured.sizes[0] + measured.sizes[1]);
  });
});

describe("fitsOneSend", () => {
  it("accepts messages of up to 120 KB each and 250 KB in all", () => {
    expect(MAX_MESSAGE_BYTES).toBe(120_000);
    expect(MAX_SEND_BYTES).toBe(250_000);
    expect(fitsOneSend({ sizes: [120_000], total: 120_000 })).toBe(true);
    expect(fitsOneSend({ sizes: [120_000, 120_000, 10_000], total: 250_000 })).toBe(true);
  });

  it("refuses a message over 120 KB, or a total over 250 KB", () => {
    expect(fitsOneSend({ sizes: [120_001], total: 120_001 })).toBe(false);
    expect(fitsOneSend({ sizes: [120_000, 120_000, 10_001], total: 250_001 })).toBe(false);
  });

  it("fits an ordinary 1,000-row import, and refuses 1,000 rows of 100-character values", () => {
    const ordinary = Array.from({ length: 1000 }, (_, i) => orderRow(i + 2, String(i + 1)));
    expect(fitsOneSend(measureBatches(buildBatches(ENVELOPE, IMPORT_ID, ordinary)))).toBe(true);
    const long = Array.from({ length: 1000 }, (_, i) => ({
      row: i + 2,
      order_date: "d".repeat(100),
      customer_id: "c".repeat(100),
      product_code: "p".repeat(100),
      quantity: "q".repeat(100),
    }));
    expect(fitsOneSend(measureBatches(buildBatches(ENVELOPE, IMPORT_ID, long)))).toBe(false);
  });
});
