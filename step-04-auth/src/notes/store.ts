import { env } from "cloudflare:workers";
import { type Identity, noteKey, notesPrefix } from "../tenant";
import { newNoteId } from "./ids";
import type { Note, NoteKind, NoteList, NotePreview } from "./schemas";
import { PREVIEW_MAX, cleanLine, makePreview, matchKey } from "./text";

// All Workers KV access for notes lives here, so the tools never touch KV directly.
//
// Every function takes the caller's identity first, and every key comes from src/tenant.ts:
// org:<orgId>:user:<userId>:note:<noteId> (FR-011 to FR-013). So another person's note ID builds a
// key in the caller's own prefix, finds nothing, and gets the same answer as an unknown ID.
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

/** Saves a new note for the caller and returns it with its ID. */
export async function saveNote(identity: Identity, input: NewNote): Promise<Note> {
  const now = Date.now();
  const note: Note = {
    id: newNoteId(now),
    account: cleanLine(input.account),
    text: input.text.trim(),
    kind: input.kind,
    ...(input.followUpDate === undefined ? {} : { followUpDate: input.followUpDate }),
    createdAt: new Date(now).toISOString(),
  };
  // Keys are built outside kv(), so a refused ID is never reported as a storage failure.
  const key = noteKey(identity, note.id);
  await kv(() => env.NOTES.put(key, JSON.stringify(note), { metadata: buildMetadata(note) }));
  return note;
}

/** Reads one of the caller's notes, or returns null when the caller has no note with that ID. */
export async function getNote(identity: Identity, id: string): Promise<Note | null> {
  const key = noteKey(identity, id);
  return kv(() => env.NOTES.get<Note>(key, "json"));
}

/** Deletes one of the caller's notes and returns its preview, or null when there is no such note. */
export async function deleteNote(identity: Identity, id: string): Promise<NotePreview | null> {
  const note = await getNote(identity, id);
  if (note === null) return null;
  const key = noteKey(identity, id);
  await kv(() => env.NOTES.delete(key));
  return toPreview(note);
}

/**
 * Lists the caller's notes newest first, optionally for one account, `limit` at a time. It reads
 * only the caller's prefix, so no other person's key is ever listed.
 *
 * KV has no "start after this key" option, so the cursor is the last note ID returned, and the
 * next page skips every key up to and including it. That stays correct when new notes arrive,
 * because new notes sort first. One extra match is collected to know whether more notes exist.
 */
export async function listNotes(identity: Identity, options: ListOptions): Promise<NoteList> {
  const prefix = notesPrefix(identity);
  const wanted = options.account === undefined ? undefined : matchKey(options.account);
  const after = options.cursor === undefined ? undefined : noteKey(identity, options.cursor);
  const found: NotePreview[] = [];
  let kvCursor: string | undefined;

  do {
    const page = await kv(() => env.NOTES.list<NoteMetadata>({ prefix, cursor: kvCursor }));
    for (const key of page.keys) {
      if (after !== undefined && key.name <= after) continue;
      if (key.metadata === null || key.metadata === undefined) continue; // every note has metadata
      if (wanted !== undefined && matchKey(key.metadata.account) !== wanted) continue;
      found.push({ id: key.name.slice(prefix.length), ...key.metadata });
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
