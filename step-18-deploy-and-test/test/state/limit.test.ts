import { describe, expect, it } from "vitest";
import { MAX_CHANGES, WINDOW_MS, takeSlot } from "../../src/state/limit";

// Step 11: the change limit's rule, as a pure function (specs/step-11-durable-objects/research.md
// R5): at most 20 accepted changes in any 60 seconds. No runtime and no clock: every time is given.

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

/** `count` change times, all `agoMs` before NOW. */
const timesAgo = (count: number, agoMs: number): number[] => Array.from({ length: count }, () => NOW - agoMs);

describe("takeSlot (research R5)", () => {
  it("allows 20 changes a minute", () => {
    expect(MAX_CHANGES).toBe(20);
    expect(WINDOW_MS).toBe(60_000);
  });

  it("accepts 20 changes, then refuses the 21st with the true wait", () => {
    let times: number[] = [];
    for (let index = 0; index < 20; index += 1) {
      const slot = takeSlot(times, NOW + index * 100);
      if (!slot.allowed) throw new Error(`change ${index + 1} was refused`);
      times = slot.times;
    }
    expect(times).toHaveLength(20);
    // The oldest change, at NOW, leaves the window at NOW + 60 s: 58 seconds after NOW + 2 s.
    expect(takeSlot(times, NOW + 2_000)).toEqual({ allowed: false, retryAfterSeconds: 58 });
  });

  it("refuses with 1 second when the oldest of 20 changes was 59 seconds ago", () => {
    expect(takeSlot(timesAgo(20, 59_000), NOW)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it("rounds a wait up to whole seconds, so a call after it is accepted", () => {
    const times = timesAgo(20, 58_500);
    expect(takeSlot(times, NOW)).toEqual({ allowed: false, retryAfterSeconds: 2 });
    expect(takeSlot(times, NOW + 2_000)).toMatchObject({ allowed: true });
  });

  it.each([60_000, 61_000])("accepts when 20 changes were %i ms ago, and drops them", (ago) => {
    expect(takeSlot(timesAgo(20, ago), NOW)).toEqual({ allowed: true, times: [NOW] });
  });

  it("drops times older than a minute, and never keeps more than 20", () => {
    const times = [...timesAgo(10, 70_000), ...timesAgo(19, 30_000)];
    const slot = takeSlot(times, NOW);
    expect(slot).toEqual({ allowed: true, times: [...timesAgo(19, 30_000), NOW] });
  });

  it("gives a refusal no times to store, and leaves the times given as they were", () => {
    const times = Object.freeze(timesAgo(20, 10_000));
    expect(takeSlot(times, NOW)).toEqual({ allowed: false, retryAfterSeconds: 50 });
    expect(times).toEqual(timesAgo(20, 10_000));
  });

  it("never asks for more than 60 seconds", () => {
    expect(takeSlot(timesAgo(20, 0), NOW)).toEqual({ allowed: false, retryAfterSeconds: 60 });
    // Times from a clock that ran ahead still give at most 60.
    expect(takeSlot(timesAgo(20, -5_000), NOW)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });
});
