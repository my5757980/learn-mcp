import {
  type ListResourcesResult,
  type McpServer,
  ProtocolError,
  ProtocolErrorCode,
  type ReadResourceResult,
  ResourceNotFoundError,
  ResourceTemplate,
  type Variables,
} from "@modelcontextprotocol/server";
import { NOTE_ID_PATTERN } from "../notes/ids";
import type { NotePreview } from "../notes/schemas";
import { NotesStorageError, getNote, listNotes } from "../notes/store";
import type { Identity } from "../tenant";
import { STORAGE_DOWN } from "../tools/results";

// Every saved note is also a read-only resource at note://<id>, so a person can attach it to a
// chat on purpose. Resources are picked by the app or the user, while tools are picked by the
// model. The texts here are the contract's, word for word
// (specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md).
//
// From step 04 the list and the reads cover only the caller's notes, in the connection's company.
// Another person's note address gets exactly the answer an unknown address gets.

/** How many notes one page of resources/list holds. */
const PAGE_SIZE = 50;

/** The longest address an error message repeats, so a huge address can't flood the reply. */
const ADDRESS_MAX = 120;

const BAD_CURSOR =
  "That page marker is not valid. Ask for the resource list again without a cursor to start from the newest note.";

/** The list entry for one note, built from list metadata only, so a list never reads a note. */
export function toNoteResource(note: NotePreview): ListResourcesResult["resources"][number] {
  return {
    uri: `note://${note.id}`,
    name: note.id,
    title: `${note.account} (${note.kind}, ${note.createdAt.slice(0, 10)})`,
    description: note.preview,
    mimeType: "text/plain",
  };
}

/**
 * An address as an error message shows it: cut to 120 characters (ending in "…" when cut), then
 * quoted as JSON, so whatever the address holds can't pose as the server's own words. The address
 * comes from a parsed URL, which percent-encodes anything outside ASCII, so a cut never splits an
 * emoji.
 */
export function quoteAddress(uri: string): string {
  const cut = uri.length <= ADDRESS_MAX ? uri : `${uri.slice(0, ADDRESS_MAX - 1)}…`;
  return JSON.stringify(cut);
}

/**
 * Reads one of the caller's notes for resources/read. The SDK calls this only for addresses that
 * match note://{id}, so `variables.id` is whatever followed note://. Addresses that don't match get
 * the SDK's own "Resource not found" error before this runs.
 */
export async function readNote(identity: Identity, uri: URL, variables: Variables): Promise<ReadResourceResult> {
  const address = uri.href;
  const id = variables.id;
  if (typeof id !== "string" || !NOTE_ID_PATTERN.test(id)) {
    throw new ResourceNotFoundError(
      address,
      `${quoteAddress(address)} is not a note address. A note address is note:// plus a note ID, ` +
        "for example note://note_2woqxd2prk7m4x9a. List the resources to see the saved notes.",
    );
  }

  const note = await withStorage(() => getNote(identity, id));
  if (note === null) {
    // Workers KV can take up to a minute to show a new note everywhere, so "not found" may
    // only mean "not here yet". The message says so, and says how to recover.
    throw new ResourceNotFoundError(
      address,
      `No saved note has the address ${quoteAddress(address)}. It may have been deleted, or, if ` +
        "it was saved in the last minute, it may not have reached this server yet. List the " +
        "resources again to see the saved notes.",
    );
  }
  return { contents: [{ uri: `note://${note.id}`, mimeType: "text/plain", text: note.text }] };
}

/** Lists one page of the caller's note resources for resources/list, newest first. */
async function listNoteResources(identity: Identity, cursor: string | undefined): Promise<ListResourcesResult> {
  if (cursor !== undefined && !NOTE_ID_PATTERN.test(cursor)) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, BAD_CURSOR);
  }
  const page = await withStorage(() => listNotes(identity, { limit: PAGE_SIZE, cursor }));
  return {
    resources: page.notes.map(toNoteResource),
    ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
  };
}

/** Registers the note://{id} template, its reader and a paged resources/list, for the caller. */
export function registerNoteResources(server: McpServer, identity: Identity): void {
  server.registerResource(
    "note",
    // No list callback: the paged resources/list below lists the notes instead.
    new ResourceTemplate("note://{id}", { list: undefined }),
    {
      title: "Account note",
      description:
        "One saved account note, as plain text. The address is note:// plus the note's ID, for example note://note_2woqxd2prk7m4x9a.",
      mimeType: "text/plain",
    },
    (uri, variables) => readNote(identity, uri, variables),
  );

  // Why replace resources/list: McpServer's built-in list ignores the client's cursor and returns
  // every resource at once, with no nextCursor (research R5). Notes can number in the thousands,
  // so this list pages at 50, newest first, with the last note ID as the cursor, the same paging
  // as list_notes.
  //
  // Why here, after registerResource: McpServer installs its own resources/list (when it is built
  // with the resources capability, or at the first registerResource) and refuses to install it if
  // a handler already exists. Setting ours afterwards replaces the built-in one.
  server.server.setRequestHandler("resources/list", (request) =>
    listNoteResources(identity, request.params?.cursor),
  );
}

/** Runs one storage call, turning a Workers KV failure into a short internal error. */
async function withStorage<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof NotesStorageError) {
      throw new ProtocolError(ProtocolErrorCode.InternalError, STORAGE_DOWN);
    }
    throw error;
  }
}
