import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type NotesEvents, announce } from "../events";
import { Account, FollowUpDate, Kind, NoteSchema, NoteText } from "../notes/schemas";
import { NotesStorageError, saveNote } from "../notes/store";
import { asData, kindTag } from "../notes/text";
import { STORAGE_DOWN_ON_SAVE, errorResult } from "./results";

const TITLE = "Save account note";

// account and text are required. kind has a default, so the JSON Schema the model sees lists only
// account and text as required (the SDK converts schemas in "input" mode, research R10).
export const CreateNoteInput = z.object({
  account: Account,
  text: NoteText,
  kind: Kind,
  followUpDate: FollowUpDate.optional(),
});

/**
 * Registers `create_note`. Called by createServer() for every request. After a note is saved, it
 * announces that the list of notes changed.
 */
export function registerCreateNote(server: McpServer, events: NotesEvents): void {
  server.registerTool(
    "create_note",
    {
      title: TITLE,
      // The first words use the user's own words ("note", "customer account"), because clients
      // such as claude.ai find tools by searching their names and descriptions.
      description:
        "Save a note about a customer account: a call, meeting, email or visit with someone at " +
        "that customer. Use when the user wants to log, record or remember what happened with a " +
        "customer. Returns the saved note with its ID.",
      inputSchema: CreateNoteInput,
      outputSchema: NoteSchema,
      annotations: {
        title: TITLE,
        readOnlyHint: false,
        destructiveHint: false, // it adds a note and never changes or removes one
        idempotentHint: false, // calling it twice saves two notes
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        const note = await saveNote(input);
        announce(events);
        return {
          content: [
            {
              type: "text",
              text: `Saved note ${note.id} for ${asData(note.account)} (${kindTag(note)}).`,
            },
          ],
          structuredContent: note,
        };
      } catch (error) {
        if (error instanceof NotesStorageError) return errorResult(STORAGE_DOWN_ON_SAVE);
        throw error;
      }
    },
  );
}
