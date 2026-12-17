// The names of the queues each environment owns. Every name starts with the environment's Worker name
// (learn-mcp-step-21 for production, learn-mcp-step-21-staging, learn-mcp-step-21-dev), so no queue is shared
// between environments or with earlier steps. A queue has one consumer, so a shared name would let one
// environment take another's messages.
//
// cloudflare.config.ts declares the queues from this function, and the Worker gets its own name through the
// WORKER_NAME text binding, so the queue handler compares a batch's queue with the same names.

/** The two queues one environment's Worker produces to and consumes. */
export function queueNames(workerName: string) {
  return {
    /** import_from_csv sends each piece of a list here, and the consumer works through it. */
    imports: `${workerName}-imports`,
    /** Where a piece goes after its last try. Its consumer marks the piece's rows as failed. */
    importsDlq: `${workerName}-imports-dlq`,
  } as const;
}
