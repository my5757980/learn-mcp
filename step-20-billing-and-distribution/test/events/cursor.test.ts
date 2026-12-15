// Poll cursors (specs/step-15-events/research.md R13; contracts/events-extension.md). Pure: a cursor is
// base64url of {"v":1,"s":<seq>,"t":<ms when issued>}, opaque to clients and checked on the way in.
import { describe, expect, it } from "vitest";
import { cursorIsStale, decodeCursor, encodeCursor } from "../../src/events/cursor";

const NOW = Date.parse("2026-12-11T09:30:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

/** base64url of a JSON value, as a client could forge one. */
function forged(value: unknown): string {
  return btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

describe("a cursor", () => {
  it("gives back the same position and issue time", () => {
    for (const seq of [0, 1, 42, 9_007_199_254_740_991]) {
      expect(decodeCursor(encodeCursor(seq, NOW))).toEqual({ seq, issuedMs: NOW });
    }
  });

  it("is base64url, with no padding, so it travels as plain text", () => {
    const cursor = encodeCursor(123_456, NOW);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cursor).toBe(forged({ v: 1, s: 123_456, t: NOW }));
  });

  it("is short", () => {
    expect(encodeCursor(9_007_199_254_740_991, NOW).length).toBeLessThan(100);
  });

  it.each([
    ["an empty cursor", ""],
    ["text that isn't base64url", "not a cursor!"],
    ["standard base64 with padding", `${forged({ v: 1, s: 5, t: NOW })}=`],
    ["base64 that isn't JSON", btoa("hello")],
    ["another version", forged({ v: 2, s: 5, t: NOW })],
    ["no version", forged({ s: 5, t: NOW })],
    ["a negative position", forged({ v: 1, s: -1, t: NOW })],
    ["a position that isn't whole", forged({ v: 1, s: 1.5, t: NOW })],
    ["a position as text", forged({ v: 1, s: "5", t: NOW })],
    ["a position past the largest safe integer", forged({ v: 1, s: 2 ** 53, t: NOW })],
    ["no issue time", forged({ v: 1, s: 5 })],
    ["a negative issue time", forged({ v: 1, s: 5, t: -1 })],
    ["an extra field", forged({ v: 1, s: 5, t: NOW, org: "acme-traders" })],
    ["a list", forged([1, 5, NOW])],
    ["null", forged(null)],
    ["over 200 characters", "A".repeat(201)],
  ])("is refused: %s", (_name, cursor) => {
    expect(decodeCursor(cursor)).toBeNull();
  });
});

describe("a stale cursor", () => {
  it("is one issued more than 30 days ago", () => {
    expect(cursorIsStale({ seq: 5, issuedMs: NOW - 31 * DAY }, NOW)).toBe(true);
    expect(cursorIsStale({ seq: 5, issuedMs: NOW - 30 * DAY - 1 }, NOW)).toBe(true);
  });

  it("isn't one issued within 30 days", () => {
    expect(cursorIsStale({ seq: 5, issuedMs: NOW - 30 * DAY }, NOW)).toBe(false);
    expect(cursorIsStale({ seq: 5, issuedMs: NOW - 29 * DAY }, NOW)).toBe(false);
    expect(cursorIsStale({ seq: 5, issuedMs: NOW }, NOW)).toBe(false);
  });
});
