// Step 11: the change limit's rule (specs/step-11-durable-objects/research.md R5): at most 20
// accepted changes in any 60 seconds, per person per company. It is a pure function, so it is
// tested with given times and no clock; the person's object (src/state/user-state.ts) keeps the
// times it returns, and only the object calls it, one call at a time.
//
// A rolling window, not a counter per clock minute: a counter would let 20 changes through at the
// end of one minute and 20 more at the start of the next, 40 within a few seconds.

/** How many changes a person may make in any window. */
export const MAX_CHANGES = 20;

/** The window, in milliseconds. */
export const WINDOW_MS = 60_000;

/** A slot taken, with the times to store, or refused, with the wait. */
export type SlotResult = { allowed: true; times: number[] } | { allowed: false; retryAfterSeconds: number };

/**
 * Takes a slot at `now` (ms since the epoch), given the times of the earlier accepted changes,
 * oldest first. Accepted: the times to store, with the old ones dropped and `now` added, never more
 * than 20. Refused: the whole seconds, from 1 to 60, until a change is accepted again; the caller
 * stores nothing, so a refused call isn't counted.
 */
export function takeSlot(times: readonly number[], now: number): SlotResult {
  const recent = times.filter((time) => time > now - WINDOW_MS);
  if (recent.length < MAX_CHANGES) return { allowed: true, times: [...recent, now] };
  // A slot frees when the change that is 20th from the newest leaves the window.
  const freesAt = recent[recent.length - MAX_CHANGES] + WINDOW_MS;
  return { allowed: false, retryAfterSeconds: Math.min(60, Math.max(1, Math.ceil((freesAt - now) / 1000))) };
}
