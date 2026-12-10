// The order-import queues (specs/step-12-queues/contracts/order-import-queue.md). wrangler.jsonc binds
// them to this Worker, and test/build/queue-config.test.ts fails if the two ever differ. A queue has
// one consumer, so each step's queues carry its own number: a copied step renames them.

/** The queue bulk_import_orders sends batches to, and the consumer reads. */
export const ORDER_IMPORTS_QUEUE = "learn-mcp-step-13-order-imports";

/** Where a batch goes after its last try; its consumer marks the batch's rows failed. */
export const ORDER_IMPORTS_DLQ = "learn-mcp-step-13-order-imports-dlq";

/** The main queue's retries after the first try: max_retries in wrangler.jsonc. */
export const MAX_RETRIES = 3;

/** Tries in all before a batch is set aside, as the gave_up reason tells the admin. */
export const MAX_TRIES = MAX_RETRIES + 1;
