// Poll cursors (specs/step-15-events/research.md R13). A cursor is a position in the company's own
// sequence of events: base64url of {"v":1,"s":<seq>,"t":<ms when issued>}. It is opaque to clients
// and checked on the way in, so a forged one is refused, and one from another company names only a
// number, which leaks nothing (each company's numbers count on their own).

import { z } from "zod";
import { MAX_CURSOR_LENGTH, RETENTION_MS } from "./names";

/** A cursor's content: the position, and when the server issued it. */
export type CursorPosition = { seq: number; issuedMs: number };

const CursorContent = z.strictObject({
  v: z.literal(1),
  s: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  t: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/** base64url without padding, the only form a cursor has. */
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** The cursor for a position: 0 is "before the company's first event". */
export function encodeCursor(seq: number, issuedMs: number): string {
  const json = JSON.stringify({ v: 1, s: seq, t: issuedMs });
  return btoa(json).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** A cursor's position, or null for anything the server didn't issue in this form. */
export function decodeCursor(cursor: string): CursorPosition | null {
  if (cursor.length === 0 || cursor.length > MAX_CURSOR_LENGTH || !BASE64URL.test(cursor)) return null;
  let parsed: unknown;
  try {
    const padded = cursor.replaceAll("-", "+").replaceAll("_", "/");
    parsed = JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)));
  } catch {
    return null;
  }
  const content = CursorContent.safeParse(parsed);
  return content.success ? { seq: content.data.s, issuedMs: content.data.t } : null;
}

/**
 * Whether a cursor was issued more than 30 days ago: events that old are gone, so a poll from it
 * reports truncated: true (research R13).
 */
export function cursorIsStale(position: CursorPosition, nowMs: number): boolean {
  return nowMs - position.issuedMs > RETENTION_MS;
}
