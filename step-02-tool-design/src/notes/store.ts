import { env } from "cloudflare:workers";
import { NOTE_KEY_PREFIX, newNoteId, noteKey } from "./ids";
import type { Note, NoteKind, NoteList, NotePreview } from "./schemas";
import { PREVIEW_MAX, cleanLine, makePreview, matchKey } from "./text";

// All Workers KV access for notes lives here, so the tools never touch KV directly.
//
// Why `env` comes from "cloudflare:workers": createMcpHandler builds a server per request but
// does not pass the Worker's env to that factory (research R9). The env holds bindings, which are
// configuration, not request data, so reading it here keeps the "nothing in memory" rule.

/** Thrown when Workers KV fails. Each tool turns it into a short message the model can act on. */
export class NotesStorageError extends Error {
  constructor(cause: unknown) {
    super("Notes storage did not respond.", { cause });
    this.name = "NotesStorageError";
  }
}

/** The metadata stored with each key: everything a list shows, so a list never reads values. */
type NoteMetadata = Omit<NotePreview, "id">;

// KV allows 1,024 bytes of metadata. Cleaning keeps the worst case near 770 bytes. This limit
// leaves headroom, and the preview is shortened if a note would still go over it.
const METADATA_MAX_BYTES = 1000;
const encoder = new TextEncoder();

export interface NewNote {
  account: string;
  text: string;
  kind: NoteKind;
  followUpDate?: string;
}

export interface ListOptions {
  account?: string;
  limit: number;
  cursor?: string;
}

/** Saves a new note and returns it with its ID. */
export async function saveNote(input: NewNote): Promise<Note> {
  const now = Date.now();
  const note: Note = {
    id: newNoteId(now),
    account: cleanLine(input.account),
    text: input.text.trim(),
    kind: input.kind,
    ...(input.followUpDate === undefined ? {} : { followUpDate: input.followUpDate }),
    createdAt: new Date(now).toISOString(),
  };
  await kv(() =>
    env.NOTES.put(noteKey(note.id), JSON.stringify(note), { metadata: buildMetadata(note) }),
  );
  return note;
}

/** Reads one note, or returns null when no note has that ID. */
export async function getNote(id: string): Promise<Note | null> {
  return kv(() => env.NOTES.get<Note>(noteKey(id), "json"));
}

/** Deletes one note and returns its preview, or returns null when no note has that ID. */
export async function deleteNote(id: string): Promise<NotePreview | null> {
  const note = await getNote(id);
  if (note === null) return null;
  await kv(() => env.NOTES.delete(noteKey(id)));
  return toPreview(note);
}

/**
 * Lists notes newest first, optionally for one account, `limit` at a time.
 *
 * KV has no "start after this key" option, so the cursor is the last note ID returned, and the
 * next page skips every key up to and including it. That stays correct when new notes arrive,
 * because new notes sort first. One extra match is collected to know whether more notes exist.
 */
export async function listNotes(options: ListOptions): Promise<NoteList> {
  const wanted = options.account === undefined ? undefined : matchKey(options.account);
  const after = options.cursor === undefined ? undefined : noteKey(options.cursor);
  const found: NotePreview[] = [];
  let kvCursor: string | undefined;

  do {
    const page = await kv(() =>
      env.NOTES.list<NoteMetadata>({ prefix: NOTE_KEY_PREFIX, cursor: kvCursor }),
    );
    for (const key of page.keys) {
      if (after !== undefined && key.name <= after) continue;
      if (key.metadata === null || key.metadata === undefined) continue; // every note has metadata
      if (wanted !== undefined && matchKey(key.metadata.account) !== wanted) continue;
      found.push({ id: key.name.slice(NOTE_KEY_PREFIX.length), ...key.metadata });
      if (found.length > options.limit) break;
    }
    // A page can be empty and still not be the last one, so follow KV's own cursor to the end.
    kvCursor = page.list_complete ? undefined : page.cursor;
  } while (kvCursor !== undefined && found.length <= options.limit);

  const hasMore = found.length > options.limit;
  const notes = found.slice(0, options.limit);
  const last = notes.at(-1);
  return {
    notes,
    count: notes.length,
    hasMore,
    ...(hasMore && last !== undefined ? { nextCursor: last.id } : {}),
  };
}

/** The short form of a note, as lists and delete receipts show it. */
function toPreview(note: Note): NotePreview {
  return { id: note.id, ...buildMetadata(note) };
}

function buildMetadata(note: Note): NoteMetadata {
  const base = {
    account: note.account,
    kind: note.kind,
    ...(note.followUpDate === undefined ? {} : { followUpDate: note.followUpDate }),
    createdAt: note.createdAt,
  };
  let max = PREVIEW_MAX;
  let metadata: NoteMetadata = { ...base, preview: makePreview(note.text, max) };
  while (encoder.encode(JSON.stringify(metadata)).length > METADATA_MAX_BYTES && max > 10) {
    max -= 10;
    metadata = { ...base, preview: makePreview(note.text, max) };
  }
  return metadata;
}

/** Runs one KV call, turning any failure into a NotesStorageError. */
async function kv<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new NotesStorageError(error);
  }
}
