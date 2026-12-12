// The order-import message (specs/step-12-queues/contracts/order-import-queue.md; research R5).
//
// bulk_import_orders splits an import's rows into batches of 50 and sends them all in one sendBatch;
// the consumer checks every message against ImportBatch before it touches anything. One schema for
// both sides, so a message the tool can build is exactly a message the consumer accepts.
//
// A message carries the tenant envelope (the company, the person and the request that started the
// import), the import ID and the rows. It never carries a role: the consumer re-checks the person's
// role in the database before it writes. Nor a token, an email or a company name.

import { z } from "zod";
import { ID_PATTERN, type TenantEnvelope } from "../tenant";

/** Rows in one message: a 1,000-row import is 20 messages. */
export const ROWS_PER_BATCH = 50;

/** Batches in one import, at most: 1,000 rows of 50. */
export const MAX_BATCHES = 20;

/** The longest value a row may carry; the parser turns a longer one into a `long` problem row. */
export const MAX_VALUE_LENGTH = 100;

/**
 * The size limits of one send, a little under the queue's own (128 KB a message, 256 KB a send), so
 * the queue's data never pushes a message over. Counted as 1,000 bytes a KB, the stricter reading.
 */
export const MAX_MESSAGE_BYTES = 120_000;
export const MAX_SEND_BYTES = 250_000;

/** Bytes added to each message's JSON for what the queue stores with it. */
const QUEUE_BYTES_PER_MESSAGE = 100;

const Value = z.string().max(MAX_VALUE_LENGTH);

/** A data row, numbered as its line in the file (the header is line 1). Values are checked later. */
export const OrderRow = z.strictObject({
  row: z.int().min(2),
  order_date: Value,
  customer_id: Value,
  product_code: Value,
  quantity: Value,
});

/** A row the parser couldn't read: the wrong number of values, a broken quote, or a long value. */
export const ProblemRow = z.strictObject({
  row: z.int().min(2),
  problem: z.enum(["values", "quote", "long"]),
  detail: z.string().max(100),
});

export const ImportRow = z.union([OrderRow, ProblemRow]);

export const ImportBatch = z
  .strictObject({
    v: z.literal(1),
    envelope: z.strictObject({
      orgId: z.string().regex(ID_PATTERN),
      userId: z.string().regex(ID_PATTERN),
      requestId: z.string().min(1).max(64),
    }),
    import_id: z.uuid(),
    batch: z.int().min(1).max(MAX_BATCHES),
    batches: z.int().min(1).max(MAX_BATCHES),
    rows: z
      .array(ImportRow)
      .min(1)
      .max(ROWS_PER_BATCH)
      // A row is recorded at most once per import, so a message never names a row twice.
      .refine((rows) => new Set(rows.map((row) => row.row)).size === rows.length, {
        error: "rows: each row number at most once",
      }),
  })
  .refine((message) => message.batch <= message.batches, { error: "batch: at most the batch count" });

export type OrderRow = z.infer<typeof OrderRow>;
export type ProblemRow = z.infer<typeof ProblemRow>;
export type ImportRow = z.infer<typeof ImportRow>;
export type ImportBatch = z.infer<typeof ImportBatch>;

/** Whether a row is one the parser couldn't read. */
export function isProblemRow(row: ImportRow): row is ProblemRow {
  return "problem" in row;
}

/** The import's messages: its rows in order, 50 to a message, numbered 1 to n of n. */
export function buildBatches(envelope: TenantEnvelope, importId: string, rows: ImportRow[]): ImportBatch[] {
  const batches = Math.ceil(rows.length / ROWS_PER_BATCH);
  return Array.from({ length: batches }, (_, index) => ({
    v: 1 as const,
    envelope: { orgId: envelope.orgId, userId: envelope.userId, requestId: envelope.requestId },
    import_id: importId,
    batch: index + 1,
    batches,
    rows: rows.slice(index * ROWS_PER_BATCH, (index + 1) * ROWS_PER_BATCH),
  }));
}

/** Each message's size as the queue counts it, near enough: its JSON in UTF-8, plus the queue's data. */
export function measureBatches(batches: ImportBatch[]): { sizes: number[]; total: number } {
  const encoder = new TextEncoder();
  const sizes = batches.map((batch) => encoder.encode(JSON.stringify(batch)).byteLength + QUEUE_BYTES_PER_MESSAGE);
  return { sizes, total: sizes.reduce((sum, size) => sum + size, 0) };
}

/** Whether the messages fit one send, so an import is never queued half-way for being too big. */
export function fitsOneSend(measured: { sizes: number[]; total: number }): boolean {
  return (
    measured.sizes.length <= MAX_BATCHES &&
    measured.sizes.every((size) => size <= MAX_MESSAGE_BYTES) &&
    measured.total <= MAX_SEND_BYTES
  );
}
