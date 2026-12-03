// Note IDs. Each note's KV key is `note:<id>`, so the order of IDs is the order of a list.
//
// KV lists keys in UTF-8 byte order and has no "newest first" option. So an ID starts with the
// creation time counted *down* from a fixed far-future number: a newer note gets a smaller number,
// and its key sorts first. Zero-padded base36 of a fixed width keeps text order equal to number
// order. Random characters at the end keep two notes made in the same millisecond apart.

const TIME_CEILING = 9_999_999_999_999; // milliseconds, about the year 2286; fits in 9 base36 characters
const TIME_WIDTH = 9;
const RANDOM_WIDTH = 7; // 36^7 is about 78 billion combinations
const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

/** `note_` followed by 16 lowercase base36 characters: 9 for the time, 7 random. */
export const NOTE_ID_PATTERN = /^note_[0-9a-z]{16}$/;

/** The prefix of every note's KV key. */
export const NOTE_KEY_PREFIX = "note:";

/** Makes a new note ID. `now` is a parameter only so tests can pick the time. */
export function newNoteId(now: number = Date.now()): string {
  const time = (TIME_CEILING - now).toString(36).padStart(TIME_WIDTH, "0");
  const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_WIDTH));
  let random = "";
  for (const byte of bytes) random += BASE36[byte % 36];
  return `note_${time}${random}`;
}

/** The KV key that holds a note. */
export function noteKey(id: string): string {
  return `${NOTE_KEY_PREFIX}${id}`;
}
