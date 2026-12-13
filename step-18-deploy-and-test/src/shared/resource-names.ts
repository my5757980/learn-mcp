// Step 18: the names of the Cloudflare resources each environment owns (specs/step-18-deploy-and-test/
// plan.md, decision 3). Every name starts with the environment's Worker name (learn-mcp-step-18 for
// production, learn-mcp-step-18-staging for staging), so no queue or Workflow is shared between
// environments or with earlier steps. A queue has one consumer, so a shared name would let one
// environment take another's messages.
//
// cloudflare.config.ts declares the queues and the Workflow from these functions, and the Worker gets
// its own name through the WORKER_NAME text binding, so the queue handler compares a batch's queue
// with the same names. One function for both means the config and the code can't drift apart.

/** The four queues one environment's Worker produces to and consumes. */
export function queueNames(workerName: string) {
  return {
    /** bulk_import_orders sends batches here, and the consumer reads them. */
    orderImports: `${workerName}-order-imports`,
    /** Where a batch goes after its last try; its consumer marks the batch's rows failed. */
    orderImportsDlq: `${workerName}-order-imports-dlq`,
    /** Each new event's message goes here. Its consumer sends the event to every webhook. */
    events: `${workerName}-events`,
    /** Where an event's message goes after its last try. Its consumer sets the event aside. */
    eventsDlq: `${workerName}-events-dlq`,
  } as const;
}

/** The sales-report Workflow's name. Workflow names are unique in the account and at most 64 characters. */
export function workflowName(workerName: string): string {
  return `${workerName}-sales-report`;
}
