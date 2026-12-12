// The order-import queues in wrangler.jsonc against src/imports/queue-names.ts (specs/step-12-queues/
// contracts/order-import-queue.md), in Node: the consumer code compares batch.queue with these names
// and the gave_up reason names the tries, so the configuration and the code must never differ. Step 15
// adds the events queues, against src/events/queue-names.ts (specs/step-15-events/contracts/
// event-delivery.md), for the same reason.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EVENTS_DLQ, EVENTS_MAX_RETRIES, EVENTS_MAX_TRIES, EVENTS_QUEUE, RETRY_DELAYS_SECONDS } from "../../src/events/queue-names.ts";
import { MAX_RETRIES, MAX_TRIES, ORDER_IMPORTS_DLQ, ORDER_IMPORTS_QUEUE } from "../../src/imports/queue-names.ts";

/** wrangler.jsonc as an object: its comments are removed first, leaving the strings as they are. */
function readJsonc(path: string): unknown {
  const text = readFileSync(path, "utf8");
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === "\\") out += text[(i += 1)] ?? "";
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else {
      out += char;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

interface QueueConfig {
  name: string;
  queues: {
    producers: Record<string, unknown>[];
    consumers: Record<string, unknown>[];
  };
}

const config = readJsonc("wrangler.jsonc") as QueueConfig;

/** The consumer of one queue, found by its name. */
const consumerOf = (queue: string) => config.queues.consumers.find((consumer) => consumer.queue === queue);

describe("the order-import queues in wrangler.jsonc", () => {
  it("bind one producer, ORDER_IMPORTS, to the main queue", () => {
    expect(config.queues.producers.filter((producer) => producer.binding === "ORDER_IMPORTS")).toEqual([
      { binding: "ORDER_IMPORTS", queue: ORDER_IMPORTS_QUEUE },
    ]);
  });

  it("consume the main queue with the planned settings, sending repeated failures to the dead-letter queue", () => {
    expect(consumerOf(ORDER_IMPORTS_QUEUE)).toEqual({
      queue: ORDER_IMPORTS_QUEUE,
      max_batch_size: 5,
      max_batch_timeout: 5,
      max_retries: MAX_RETRIES,
      max_concurrency: 1,
      dead_letter_queue: ORDER_IMPORTS_DLQ,
    });
  });

  it("consume the dead-letter queue in the same Worker, with no queue after it", () => {
    expect(consumerOf(ORDER_IMPORTS_DLQ)).toEqual({
      queue: ORDER_IMPORTS_DLQ,
      max_batch_size: 5,
      max_batch_timeout: 5,
      max_retries: 3,
      max_concurrency: 1,
    });
  });

  it("name both queues after this step's Worker, so no other step can take their messages", () => {
    expect(ORDER_IMPORTS_QUEUE).toBe(`${config.name}-order-imports`);
    expect(ORDER_IMPORTS_DLQ).toBe(`${config.name}-order-imports-dlq`);
  });

  it("count the first try and every retry in MAX_TRIES", () => {
    expect(MAX_TRIES).toBe(MAX_RETRIES + 1);
  });
});

describe("the events queues in wrangler.jsonc (step 15)", () => {
  it("bind one producer, EVENTS, to the events queue, beside ORDER_IMPORTS", () => {
    expect(config.queues.producers).toEqual([
      { binding: "ORDER_IMPORTS", queue: ORDER_IMPORTS_QUEUE },
      { binding: "EVENTS", queue: EVENTS_QUEUE },
    ]);
  });

  it("consume the events queue one message at a time, with 4 retries, then the dead-letter queue", () => {
    expect(consumerOf(EVENTS_QUEUE)).toEqual({
      queue: EVENTS_QUEUE,
      max_batch_size: 1,
      max_batch_timeout: 0,
      max_retries: EVENTS_MAX_RETRIES,
      max_concurrency: 1,
      dead_letter_queue: EVENTS_DLQ,
    });
    expect(EVENTS_MAX_RETRIES).toBe(4);
  });

  it("consume the dead-letter queue in the same Worker, with no queue after it", () => {
    expect(consumerOf(EVENTS_DLQ)).toEqual({
      queue: EVENTS_DLQ,
      max_batch_size: 1,
      max_batch_timeout: 0,
      max_retries: 3,
      max_concurrency: 1,
    });
  });

  it("make four consumers in all: the two import queues, then the two events queues", () => {
    expect(config.queues.consumers.map((consumer) => consumer.queue)).toEqual([
      ORDER_IMPORTS_QUEUE,
      ORDER_IMPORTS_DLQ,
      EVENTS_QUEUE,
      EVENTS_DLQ,
    ]);
  });

  it("name both queues after this step's Worker, so no other step can take their messages", () => {
    expect(EVENTS_QUEUE).toBe(`${config.name}-events`);
    expect(EVENTS_DLQ).toBe(`${config.name}-events-dlq`);
  });

  it("count the first try and every retry, with one delay for each retry", () => {
    expect(EVENTS_MAX_TRIES).toBe(EVENTS_MAX_RETRIES + 1);
    expect(RETRY_DELAYS_SECONDS).toEqual([30, 60, 120, 240]);
    expect(RETRY_DELAYS_SECONDS).toHaveLength(EVENTS_MAX_RETRIES);
  });
});
