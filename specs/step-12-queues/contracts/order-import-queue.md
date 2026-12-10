# Contract: The Order-Import Queue

**Feature**: [../spec.md](../spec.md) | **Research**: [../research.md](../research.md) R2 to R12

## Queues and settings (`wrangler.jsonc`)

```jsonc
"queues": {
  "producers": [
    { "binding": "ORDER_IMPORTS", "queue": "learn-mcp-step-12-order-imports" }
  ],
  "consumers": [
    {
      "queue": "learn-mcp-step-12-order-imports",
      "max_batch_size": 5,
      "max_batch_timeout": 5,
      "max_retries": 3,
      "max_concurrency": 1,
      "dead_letter_queue": "learn-mcp-step-12-order-imports-dlq"
    },
    {
      "queue": "learn-mcp-step-12-order-imports-dlq",
      "max_batch_size": 5,
      "max_batch_timeout": 5,
      "max_retries": 3,
      "max_concurrency": 1
    }
  ]
}
```

The queue names, `max_retries` and the tries named in the `gave_up` reason are also constants in
`src/imports/queue-names.ts`. A Node test reads `wrangler.jsonc` and fails if they differ.

## The message

Sent with `contentType: "json"`, one per batch, all of an import's batches in one `sendBatch`.

```ts
const Row = z.union([
  z.object({
    row: z.int().min(2),
    order_date: z.string().max(100),
    customer_id: z.string().max(100),
    product_code: z.string().max(100),
    quantity: z.string().max(100),
  }).strict(),
  z.object({
    row: z.int().min(2),
    problem: z.enum(["values", "quote", "long"]),
    detail: z.string().max(100),
  }).strict(),
]);

export const ImportBatch = z.object({
  v: z.literal(1),
  envelope: z.object({
    orgId: z.string().regex(ID_PATTERN),
    userId: z.string().regex(ID_PATTERN),
    requestId: z.string().min(1).max(64),
  }).strict(),
  import_id: z.uuid(),
  batch: z.int().min(1).max(20),
  batches: z.int().min(1).max(20),
  rows: z.array(Row).min(1).max(50),   // row numbers unique, checked by a refine
}).strict();
```

**The producer guarantees**:

- The envelope is `envelopeFor(ctx)` of the request that started the import.
- The import was saved as `queued` before the send.
- No role, token, email, company name or other company's data is in a message.
- Each message is under 120 KB and the send under 250 KB (research R5).

## What the consumer does with each message (main queue)

| Situation | Database | Message | Log event |
| --- | --- | --- | --- |
| Fails the schema | nothing | ack | `import.batch.invalid` |
| Unknown company (tier) | nothing | ack | `import.batch.unknown_company` |
| Import not found in the envelope's company, or started by someone else | nothing | ack | `import.batch.unknown_import` |
| Import `failed` | nothing | ack | `import.batch.import_failed` |
| All its rows already recorded (a redelivery) | finish check only | ack | `import.batch.repeat` |
| Import `stopped` | its new rows failed (`stopped`) | ack | `import.batch.stopped` |
| Starter no longer a member, or no longer an admin | import `stopped` with the reason; new rows failed (`stopped`) | ack | `import.batch.refused` |
| Starter still an admin | valid rows become orders (`done`), the rest failed with reasons | ack | `import.batch.written` |
| An error that may pass (research R10) | rolled back | `retry({ delaySeconds })`: 30, 120, then 300 | `import.batch.retry` |

A log line carries the company first, then the request ID, the import ID, the batch, the attempt,
the event and, for `written`, the counts done and failed. It never carries row values, emails or
tokens.

## The dead-letter queue's consumer

| Situation | Database | Message | Log event |
| --- | --- | --- | --- |
| Fails the schema, unknown company or import | nothing | ack | `import.dead.invalid` |
| Otherwise | the batch's unrecorded rows failed (`gave_up`); finish check | ack | `import.dead.gave_up` |
| An error that may pass | rolled back | `retry({ delaySeconds })` | `import.dead.retry` |

After its own three retries a dead-letter message is dropped, and its import stays `running`
(research R11, a known limit).

## The `queue` handler

```ts
export default {
  fetch,  // as step 11
  async queue(batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext) {
    if (batch.queue === ORDER_IMPORTS_QUEUE) return handleImportBatches(batch, env);
    if (batch.queue === ORDER_IMPORTS_DLQ) return handleDeadBatches(batch, env);
    // No other queue is bound to this Worker. Log it and leave the messages to retry.
  },
} satisfies ExportedHandler<Env>;
```

Messages are handled one at a time, and each is acknowledged or retried on its own.
