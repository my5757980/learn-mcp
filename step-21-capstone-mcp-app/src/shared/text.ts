// Text that people type: how it is tidied before it is stored, and how it is quoted when it is shown.
//
// Names and notes are one line each. Tidying turns every run of spaces and line breaks into one space, so two
// spellings of the same name match, and a note can't fake the start of a new line in an answer.

/** The longest text of each kind. The database checks the same numbers (db/migrations/0003_catalog.sql). */
export const MAX_TEXT = { productName: 120, categoryName: 60, supplierName: 80, companyName: 80, note: 500 } as const;

/** One line: every run of white space becomes one space, and none is left at the ends. */
export function oneLine(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * Characters that no name or note may hold: control characters, and the ones that turn the reading direction
 * around, which can make a text look like another one. Urdu and Arabic letters don't need them.
 */
const NOT_ALLOWED = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

/** Whether `text` holds only characters that a name or a note may have. */
export function isPlainText(text: string): boolean {
  return !NOT_ALLOWED.test(text);
}

/**
 * Stored text as it appears inside an answer. JSON quoting escapes quotes and line breaks, so a name or a note can
 * never break out of its quotes and pose as the server's own words (book lesson 17.7).
 */
export function asData(text: string): string {
  return JSON.stringify(text);
}

/** `text` as a pattern for ILIKE that finds it anywhere, with its own %, _ and \ taken literally. */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** "1 product", "2 products": the count with the right word. */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}
