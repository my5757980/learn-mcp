import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type { Note, NoteList } from "../../src/notes/schemas";
import { type NewNote, saveNote } from "../../src/notes/store";
import type { Identity } from "../../src/tenant";
import { DEFAULT_IDENTITY } from "./seed";

/** What a tool call returned, in the shape the tests need. */
export interface ToolCall {
  isError: boolean;
  /** The text of the first content block: what clients that read only text see. */
  text: string;
  structured: Record<string, unknown> | undefined;
}

/** Calls a tool through the real MCP client and returns its result. */
export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCall> {
  const result = await client.callTool({ name, arguments: args });
  const first = result.content[0];
  return {
    isError: result.isError === true,
    text: first?.type === "text" ? first.text : "",
    structured: result.structuredContent as Record<string, unknown> | undefined,
  };
}

/** Saves a note and returns it, failing the test if the tool reports an error. */
export async function createNote(client: Client, args: Record<string, unknown>): Promise<Note> {
  const result = await call(client, "create_note", args);
  if (result.isError) throw new Error(`create_note failed: ${result.text}`);
  return result.structured as Note;
}

/** Lists notes and returns the structured page, failing the test on an error. */
export async function listNotes(client: Client, args: Record<string, unknown> = {}): Promise<NoteList> {
  const result = await call(client, "list_notes", args);
  if (result.isError) throw new Error(`list_notes failed: ${result.text}`);
  return result.structured as NoteList;
}

/** The IDs of some notes or previews, in order. */
export function idsOf(notes: { id: string }[]): string[] {
  return notes.map((note) => note.id);
}

/** Waits a few milliseconds, so the next note gets a later creation time and a clear order. */
export function pause(ms = 3): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Empties the test KV store. The Vitest plugin keeps one store for all the tests in a file, so
 * tests that count notes call this in beforeEach to start from nothing.
 */
export async function clearNotes(): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.NOTES.list({ cursor });
    await Promise.all(page.keys.map((key) => env.NOTES.delete(key.name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor !== undefined);
}

/**
 * Saves notes straight through the store, oldest first, and returns them newest first, the order
 * every list uses. Tests that need many notes (60 for paging) use this instead of 60 tool calls,
 * which is much faster. The pause gives each note a later creation time, so the order is clear.
 * The notes belong to `identity`: the default test person unless a test says otherwise.
 */
export async function seedNotes(notes: NewNote[], identity: Identity = DEFAULT_IDENTITY): Promise<Note[]> {
  const saved: Note[] = [];
  for (const note of notes) {
    saved.push(await saveNote(identity, note));
    await pause();
  }
  return saved.reverse();
}
