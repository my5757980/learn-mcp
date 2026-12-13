// The cron trigger in wrangler.jsonc against src/events/queue-names.ts (specs/step-15-events/
// contracts/event-delivery.md "Publishing"), in Node: the scheduled handler runs the outbox relay for
// this schedule, so the configuration and the code must never differ.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RELAY_CRON } from "../../src/events/queue-names.ts";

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

const config = readJsonc("wrangler.jsonc") as { triggers?: { crons?: unknown } };

describe("the cron trigger in wrangler.jsonc", () => {
  it("is exactly one schedule: minute 7 of every hour, for the outbox relay", () => {
    expect(config.triggers?.crons).toEqual(["7 * * * *"]);
    expect(RELAY_CRON).toBe("7 * * * *");
  });
});
