// The order-import queues' limits (specs/step-12-queues/contracts/order-import-queue.md). Step 18: the
// queues' names differ per environment, so they come from src/shared/resource-names.ts. cloudflare.config.ts
// declares the queues with these limits, and test/build/queue-config.test.ts fails if the two ever differ.

/** The main queue's retries after the first try: maxRetries in cloudflare.config.ts. */
export const MAX_RETRIES = 3;

/** Tries in all before a batch is set aside, as the gave_up reason tells the admin. */
export const MAX_TRIES = MAX_RETRIES + 1;
