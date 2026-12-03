// Small text helpers for notes. They are pure (no KV, no I/O), so they are easy to test.

// Any run of whitespace, control characters (\p{Cc}) or lone surrogates (\p{Cs}: half of a
// broken emoji). With the `u` flag a whole emoji counts as one character, so only broken halves
// match \p{Cs}.
const MESSY_RUN = /[\s\p{Cc}\p{Cs}]+/gu;

/** Makes a value one tidy line: every messy run becomes one space, and the ends are trimmed. */
export function cleanLine(value: string): string {
  return value.replace(MESSY_RUN, " ").trim();
}

/**
 * The form used to compare account names, so "karachi foods " finds "Karachi Foods".
 * NFC makes the two Unicode spellings of letters such as "é" equal. It is worked out when it is
 * needed and never stored.
 */
export function matchKey(account: string): string {
  return cleanLine(account).normalize("NFC").toLowerCase();
}

/**
 * A stored value (account, note text or preview) as it appears inside a tool's text summary.
 * JSON quoting escapes quotes and line breaks, so a value can never break out of its quotes and
 * pose as the server's own words (FR-012, book lesson 17.7 on untrusted output).
 */
export function asData(value: string): string {
  return JSON.stringify(value);
}

/** The short tag that the summaries share: "call, follow-up 2026-12-04", or just "call". */
export function kindTag(note: { kind: string; followUpDate?: string }): string {
  return note.followUpDate === undefined ? note.kind : `${note.kind}, follow-up ${note.followUpDate}`;
}

/** The longest preview a list shows, in UTF-16 units (what Zod's max() counts). */
export const PREVIEW_MAX = 120;

/**
 * A one-line preview of a note's text for list results: at most `max` units, ending in "…" when
 * it is cut. It never splits an emoji in half.
 */
export function makePreview(text: string, max: number = PREVIEW_MAX): string {
  const line = cleanLine(text);
  if (line.length <= max) return line;
  let cut = line.slice(0, max - 1);
  // A high surrogate at the end is the first half of an emoji whose second half was cut off.
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
