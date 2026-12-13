// The cron trigger in cloudflare.config.ts against src/events/queue-names.ts (specs/step-15-events/
// contracts/event-delivery.md "Publishing"), in Node: the scheduled handler runs the outbox relay for
// this schedule, so the configuration and the code must never differ. Step 18: in every mode.
import { describe, expect, it } from "vitest";
import { RELAY_CRON } from "../../src/events/queue-names.ts";
import { MODES, WORKERS } from "./config.ts";

describe.each(MODES)("the cron trigger in cloudflare.config.ts, %s mode", (mode) => {
  it("is exactly one schedule: minute 7 of every hour, for the outbox relay", () => {
    expect(WORKERS[mode].triggers.filter((trigger) => trigger.type === "scheduled")).toEqual([{ type: "scheduled", schedule: "7 * * * *" }]);
    expect(RELAY_CRON).toBe("7 * * * *");
  });
});
