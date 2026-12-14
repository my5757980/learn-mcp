// The queues in cloudflare.config.ts against src/imports/queue-names.ts (specs/step-12-queues/
// contracts/order-import-queue.md) and src/events/queue-names.ts (specs/step-15-events/contracts/
// event-delivery.md), in Node: the consumer code compares batch.queue with these names and the
// gave_up reason names the tries, so the configuration and the code must never differ. Step 18: the
// names come from src/shared/resource-names.ts and start with each environment's Worker name, so this
// runs for every mode, and the Worker learns its own name through the WORKER_NAME text binding.
import { describe, expect, it } from "vitest";
import { EVENTS_MAX_RETRIES, EVENTS_MAX_TRIES, RETRY_DELAYS_SECONDS } from "../../src/events/queue-names.ts";
import { MAX_RETRIES, MAX_TRIES } from "../../src/imports/queue-names.ts";
import { queueNames } from "../../src/shared/resource-names.ts";
import { MODES, WORKERS, bindingsOf, consumersOf } from "./config.ts";

describe.each(MODES)("the queues in cloudflare.config.ts, %s mode", (mode) => {
  const worker = WORKERS[mode];
  const queues = queueNames(worker.name);
  const consumers = consumersOf(worker);

  it("tell the Worker its own name, which every queue name starts with", () => {
    expect(worker.env.WORKER_NAME).toEqual({ type: "text", value: worker.name });
    for (const name of Object.values(queues)) expect(name.startsWith(`${worker.name}-`)).toBe(true);
  });

  it("bind two producers: ORDER_IMPORTS to the order-import queue and EVENTS to the events queue", () => {
    expect(bindingsOf(worker, "queue")).toEqual({
      ORDER_IMPORTS: { type: "queue", name: queues.orderImports },
      EVENTS: { type: "queue", name: queues.events },
    });
  });

  it("consume the order-import queue with the planned settings, sending repeated failures to its dead-letter queue", () => {
    expect(consumers.get(queues.orderImports)).toEqual({
      type: "queue",
      name: queues.orderImports,
      deadLetterQueue: queues.orderImportsDlq,
      maxBatchSize: 5,
      maxBatchTimeout: 5,
      maxConcurrency: 1,
      maxRetries: MAX_RETRIES,
    });
  });

  it("consume the order-import dead-letter queue in the same Worker, with no queue after it", () => {
    expect(consumers.get(queues.orderImportsDlq)).toEqual({
      type: "queue",
      name: queues.orderImportsDlq,
      maxBatchSize: 5,
      maxBatchTimeout: 5,
      maxConcurrency: 1,
      maxRetries: 3,
    });
  });

  it("consume the events queue one message at a time, with 4 retries, then its dead-letter queue", () => {
    expect(consumers.get(queues.events)).toEqual({
      type: "queue",
      name: queues.events,
      deadLetterQueue: queues.eventsDlq,
      maxBatchSize: 1,
      maxBatchTimeout: 0,
      maxConcurrency: 1,
      maxRetries: EVENTS_MAX_RETRIES,
    });
    expect(EVENTS_MAX_RETRIES).toBe(4);
  });

  it("consume the events dead-letter queue in the same Worker, with no queue after it", () => {
    expect(consumers.get(queues.eventsDlq)).toEqual({
      type: "queue",
      name: queues.eventsDlq,
      maxBatchSize: 1,
      maxBatchTimeout: 0,
      maxConcurrency: 1,
      maxRetries: 3,
    });
  });

  it("make four consumers in all: the two import queues, then the two events queues", () => {
    expect([...consumers.keys()]).toEqual([queues.orderImports, queues.orderImportsDlq, queues.events, queues.eventsDlq]);
  });
});

describe("the tries", () => {
  it("count the first try and every retry in MAX_TRIES", () => {
    expect(MAX_TRIES).toBe(MAX_RETRIES + 1);
  });

  it("count the first try and every retry of an event, with one delay for each retry", () => {
    expect(EVENTS_MAX_TRIES).toBe(EVENTS_MAX_RETRIES + 1);
    expect(RETRY_DELAYS_SECONDS).toEqual([30, 60, 120, 240]);
    expect(RETRY_DELAYS_SECONDS).toHaveLength(EVENTS_MAX_RETRIES);
  });
});
