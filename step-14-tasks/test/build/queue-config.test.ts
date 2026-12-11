// The order-import queues in wrangler.jsonc against src/imports/queue-names.ts (specs/step-12-queues/
// contracts/order-import-queue.md), in Node: the consumer code compares batch.queue with these names
// and the gave_up reason names the tries, so the configuration and the code must never differ.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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

describe("the order-import queues in wrangler.jsonc", () => {
  it("bind one producer, ORDER_IMPORTS, to the main queue", () => {
    expect(config.queues.producers).toEqual([{ binding: "ORDER_IMPORTS", queue: ORDER_IMPORTS_QUEUE }]);
  });

  it("consume the main queue with the planned settings, sending repeated failures to the dead-letter queue", () => {
    expect(config.queues.consumers[0]).toEqual({
      queue: ORDER_IMPORTS_QUEUE,
      max_batch_size: 5,
      max_batch_timeout: 5,
      max_retries: MAX_RETRIES,
      max_concurrency: 1,
      dead_letter_queue: ORDER_IMPORTS_DLQ,
    });
  });

  it("consume the dead-letter queue in the same Worker, with no queue after it", () => {
    expect(config.queues.consumers[1]).toEqual({
      queue: ORDER_IMPORTS_DLQ,
      max_batch_size: 5,
      max_batch_timeout: 5,
      max_retries: 3,
      max_concurrency: 1,
    });
    expect(config.queues.consumers).toHaveLength(2);
  });

  it("name both queues after this step's Worker, so no other step can take their messages", () => {
    expect(ORDER_IMPORTS_QUEUE).toBe(`${config.name}-order-imports`);
    expect(ORDER_IMPORTS_DLQ).toBe(`${config.name}-order-imports-dlq`);
  });

  it("count the first try and every retry in MAX_TRIES", () => {
    expect(MAX_TRIES).toBe(MAX_RETRIES + 1);
  });
});
